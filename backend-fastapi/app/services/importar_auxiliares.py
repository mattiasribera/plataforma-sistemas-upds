"""Import the auxiliares team data from their Supabase backup into `horarios.*`.

Source: a directory with one JSON array per table (`public.<tabla>` of the
Supabase project, same table names as `horarios.<tabla>`).

Ids: perfil uuids are kept (imported with `usuario_id NULL` and their correo,
so `ensure_perfil` links them on the first Google sign-in), except the merges
in `Reglas` and the perfiles of people who already have a Soporte account
(correo equal to a `Usuarios` Email/GoogleEmail, or a name in
`Reglas.cuentas`): those are fused into that account's perfil, whose rol
always comes from `Usuarios`. Every other row gets a new id and its foreign keys are remapped
by natural key: ambientes by codigo, PCs by (ambiente codigo, etiqueta),
docentes by nombres+apellidos, materias / carreras by nombre, feriados by
fecha, sistemas / tipos de reserva by codigo, software and fallas de PC by
nombre. Catalogue rows that already exist are reused, never updated; fallas
are only mapped (an id with no target falla is reported).

The schedule chain (asignaciones → horarios → fechas → reservas → cesiones →
reubicaciones) needs the class-date tables; without them a `dias` asignacion
has no class day at all, so the whole chain is skipped and reported.

Idempotency: every inserted row is recorded in `horarios.migracion_origen`
(`origen = 'supabase:<tabla>'`); a re-run reuses those ids and inserts nothing.

Re-runs with a newer export bring source edits into the rows this importer
created (only those tracked in `migracion_origen`, only the columns it maps):
each change is reported as `actualizada_en_origen` with its columns. Perfiles
take rol/activo/turno from the source unless they are linked to a Usuarios
account (their role comes from Usuarios). Schedule-chain rows whose source row
is gone are deleted (`borrada_en_origen`), children first and before the clash
checks run, so a chain that is consistent in the source imports cleanly. A
table missing from the export deletes nothing.

Triggers are honoured, never bypassed: each row is inserted in its own
savepoint, and a row the database rejects (not a class day, bad range…) is
skipped and reported with the database message. The clash checks are
deferred constraint triggers and a clash is often solved by a later row (a
reubicacion or cesion of the same date), so they run once the whole chain is
in place; a clash left after that rolls back the whole chain (its own
savepoint), reported as `cadena_horario_rechazada` — the rest still lands.

Shift closes (reportes_turno and their tareas) are imported as already
decided (`validado`): the source has no validation step, and a pending close
would alert the jefes. Their photos stayed in the old storage, so foto_path is
dropped (reported once). Source tables listed in `TABLAS_NO_IMPORTADAS` are
reported, never read.

The caller owns the transaction: commit after an applied run, roll back for a
dry-run (the plan is computed by really running it, so it is exact).
"""

import json
from collections import Counter
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.models.usuario import Usuario
from app.services.asignacion_perfiles import ensure_perfil
from app.services.migracion_soporte import Resultado, nombres_compatibles, normalizar

ORIGEN = "supabase:"
# Without these three the schedule chain is not imported (see module doc).
ARCHIVOS_FECHAS = ("asignacion_fechas.json", "cesion_fechas.json", "reserva_horarios.json")
# Not needed: the PC never blocks an attention of these tipos.
TIPOS_SIN_PC_ACTIVA = {"correctivo", "cambio_estado"}
MARCA_FOTO = "[Migrado] La foto quedó en el almacenamiento anterior y no está disponible."
# Schedule-chain tables, children first: the order stale rows are deleted in.
CADENA_HIJOS_PRIMERO = (
    "reubicaciones",
    "cesion_fechas",
    "cesiones",
    "reserva_horarios",
    "reservas",
    "asignacion_fechas",
    "asignacion_horarios",
    "asignaciones",
)
# Class-date tables have no id: a row is its parent plus the fecha.
PADRE_DE_FECHAS = {"asignacion_fechas": "asignacion_id", "cesion_fechas": "cesion_id"}
# Filled with a default on insert: a NULL source value keeps the target value.
CON_DEFECTO = frozenset({"creado_en", "lote"})
LICENCIAS = ("gratuita", "mixta", "paga")
# Source software columns with no place in horarios.software.
SOFTWARE_SIN_DESTINO = "tipo, categoria, version, notas"
# Source tables with no counterpart to import into.
TABLAS_NO_IMPORTADAS = ("pc_componentes", "pc_conexion", "pc_equipos", "solicitudes_baja", "turnos_trabajo")


@dataclass(frozen=True)
class Reglas:
    """Identity decisions for the backup perfiles, keyed by normalized nombre."""

    # Perfiles not imported: their references become NULL (or the row is skipped).
    omitir: Mapping[str, str] = field(default_factory=dict)
    # Perfil collapsed into another backup perfil (nombre → nombre kept).
    fusionar: Mapping[str, str] = field(default_factory=dict)
    # Perfiles that belong to an existing Soporte account (matched by DisplayName).
    # A perfil whose correo is a Usuarios Email/GoogleEmail is matched as well.
    cuentas: frozenset[str] = frozenset()


REGLAS = Reglas(
    omitir={"admin de prueba": "perfil_de_prueba"},
    fusionar={"ivan tapiaruiz": "ivan tapia"},
    # Soporte técnicos that are only visitors in the auxiliares system.
    cuentas=frozenset(
        {"carla nadia benavides molina", "jose maria rocha", "rodrigo saavedra rojas"}
    ),
)


class _Fallo:
    """Sentinel: the database rejected the row."""


FALLO = _Fallo()


def leer_backup(directorio: Path) -> tuple[dict[str, list[dict[str, Any]]], list[str]]:
    """Every `<tabla>.json` in the directory as a list of rows, plus the JSON
    files that are not a table (e.g. the export's `resumen.json`)."""
    if not directorio.is_dir():
        raise FileNotFoundError(f"no existe la carpeta del backup: {directorio}")
    tablas: dict[str, list[dict[str, Any]]] = {}
    ignorados: list[str] = []
    for ruta in sorted(directorio.glob("*.json")):
        datos = json.loads(ruta.read_text(encoding="utf-8"))
        if not isinstance(datos, list):
            ignorados.append(ruta.name)
            continue
        tablas[ruta.stem] = [dict(f) for f in datos]  # pyright: ignore[reportUnknownArgumentType]
    return tablas, ignorados


def _mensaje(exc: DBAPIError) -> str:
    """First line of the database error message."""
    return str(exc.orig).strip().splitlines()[0] if exc.orig else str(exc)


def _faltan(
    fila: Mapping[str, Any], params: Mapping[str, Any], obligatorias: Iterable[str], opcionales: Iterable[str]
) -> list[str]:
    """Mapped references that resolved to nothing: required ones, and optional
    ones the source row does set."""
    faltan = [c for c in obligatorias if params.get(c) is None]
    return faltan + [c for c in opcionales if fila.get(c) and params.get(c) is None]


def _clave_docente(fila: Mapping[str, Any]) -> str:
    return normalizar(f"{fila.get('nombres') or ''} {fila.get('apellidos') or ''}")


class Importador:
    def __init__(
        self, conn: Connection, tablas: dict[str, list[dict[str, Any]]], res: Resultado, reglas: Reglas
    ) -> None:
        self.conn = conn
        self.tablas = tablas
        self.res = res
        self.reglas = reglas
        self.perfiles: dict[str, str | None] = {}
        self.ambientes: dict[int, int] = {}
        self.pcs: dict[int, tuple[int, str]] = {}
        self.docentes: dict[int, int] = {}
        self.materias: dict[int, int] = {}
        self.carreras: dict[int, int] = {}
        self.sistemas: dict[int, int] = {}
        self.tipos_reserva: dict[int, int] = {}
        self.software: dict[int, int] = {}
        self.etiquetas_pc: dict[int, str] = {}
        self._tipos_por_tabla: dict[str, dict[str, str]] = {}

    # ---- helpers -----------------------------------------------------------

    def filas(self, tabla: str) -> list[dict[str, Any]]:
        return self.tablas.get(tabla, [])

    def _sql(self, sql: str, params: Mapping[str, Any] | None = None) -> Any:
        return self.conn.execute(text(sql), dict(params or {}))

    def _registro(self, tabla: str) -> dict[str, str]:
        return {
            f.origen_id: f.destino_id
            for f in self._sql(
                "select origen_id, destino_id from horarios.migracion_origen where origen = :o",
                {"o": ORIGEN + tabla},
            )
        }

    def _registrar(self, tabla: str, origen_id: Any, destino_id: Any) -> None:
        self._sql(
            "insert into horarios.migracion_origen (origen, origen_id, destino, destino_id) "
            "values (:o, :oi, :d, :di) on conflict (origen, origen_id) do nothing",
            {"o": ORIGEN + tabla, "oi": str(origen_id), "d": f"horarios.{tabla}", "di": str(destino_id)},
        )

    def _insertar(self, seccion: str, origen_id: Any, sql: str, params: Mapping[str, Any]) -> Any:
        """Run one write (insert, update or delete … RETURNING) in its own
        savepoint. Returns the RETURNING value (None when no row was written)
        or FALLO when the database refuses it."""
        try:
            with self.conn.begin_nested():
                return self._sql(sql, params).scalar()
        except DBAPIError as exc:
            mensaje = _mensaje(exc)
            self.res.conteos[f"{seccion}_rechazados"] += 1
            self.res.reportar(seccion, origen_id, "rechazada_por_la_base", mensaje)
            return FALLO

    def _tipos(self, tabla: str) -> dict[str, str]:
        """Column name → SQL type of `horarios.<tabla>`, for typed comparisons."""
        if tabla not in self._tipos_por_tabla:
            self._tipos_por_tabla[tabla] = {
                f.attname: f.tipo
                for f in self._sql(
                    "select attname, format_type(atttypid, atttypmod) as tipo from pg_attribute "
                    "where attrelid = cast(:t as regclass) and attnum > 0 and not attisdropped",
                    {"t": f"horarios.{tabla}"},
                )
            }
        return self._tipos_por_tabla[tabla]

    def _actualizar(self, tabla: str, origen_id: Any, destino_id: Any, valores: Mapping[str, Any]) -> None:
        """Bring source edits into a row this importer created: set the columns
        of `valores` whose target value differs (compared by the database, cast
        to the column type) and report them."""
        tipos = self._tipos(tabla)
        columnas = [c for c, v in valores.items() if not (v is None and c in CON_DEFECTO)]
        if not columnas:
            return
        params = {f"v_{c}": valores[c] for c in columnas} | {"destino_id": str(destino_id)}
        clave = f"id = cast(:destino_id as {tipos['id']})"
        distintas = self._sql(
            "select "
            + ", ".join(f"{c} is distinct from cast(:v_{c} as {tipos[c]}) as {c}" for c in columnas)
            + f" from horarios.{tabla} where {clave}",
            params,
        ).mappings().first()
        cambiadas = [c for c in columnas if distintas is not None and distintas[c]]
        if not cambiadas:
            return
        hecho = self._insertar(
            tabla,
            origen_id,
            f"update horarios.{tabla} set "
            + ", ".join(f"{c} = cast(:v_{c} as {tipos[c]})" for c in cambiadas)
            + f" where {clave} returning id",
            params,
        )
        if hecho is FALLO or hecho is None:
            return
        self.res.conteos[f"{tabla}_actualizados"] += 1
        self.res.reportar(tabla, origen_id, "actualizada_en_origen", ", ".join(cambiadas))

    def _perfil(self, uid: Any, seccion: str, origen_id: Any) -> str | None:
        """Target perfil for a backup uuid; None when it was skipped/unknown."""
        if not uid:
            return None
        destino = self.perfiles.get(str(uid))
        if destino is None:
            self.res.conteos["referencias_a_perfil_omitido"] += 1
            if str(uid) not in self.perfiles:
                self.res.reportar(seccion, origen_id, "perfil_desconocido", uid)
        return destino

    def _contar(self, tabla: str, resultado: Any) -> None:
        if resultado is FALLO:
            return
        self.res.conteos[f"{tabla}_nuevos" if resultado is not None else f"{tabla}_existentes"] += 1

    # ---- 1. perfiles -------------------------------------------------------

    def perfiles_(self) -> None:
        filas = self.filas("perfiles")
        if not filas:
            self.res.reportar("archivos", "perfiles.json", "archivo_ausente", "sin perfiles")
        por_nombre = {normalizar(f["nombre_completo"]): f for f in filas}
        # id → linked Usuarios id (None while nobody signed in with it).
        existentes = {
            str(f.id): f.usuario_id
            for f in self._sql("select id, usuario_id from horarios.perfiles")
        }
        nuestros = self._registro("perfiles")
        por_correo = {
            (f.correo or "").lower(): str(f.id)
            for f in self._sql("select id, correo from horarios.perfiles")
        }
        usuarios = list(self._sql('select "Id", "DisplayName", "Email", "GoogleEmail" from "Usuarios"'))
        fusionados: list[tuple[str, str]] = []
        for fila in filas:
            uid = str(fila["id"])
            nombre = normalizar(fila["nombre_completo"])
            if nombre in self.reglas.omitir:
                self.perfiles[uid] = None
                self.res.conteos["perfiles_omitidos"] += 1
                self.res.reportar("perfiles", uid, "perfil_omitido", self.reglas.omitir[nombre])
                continue
            if nombre in self.reglas.fusionar:
                fusionados.append((uid, self.reglas.fusionar[nombre]))
                continue
            correo = (fila.get("correo") or "").strip().lower()
            cuenta = self._cuenta(usuarios, fila["nombre_completo"], correo)
            if cuenta is not None:
                self.perfiles[uid] = self._perfil_de_cuenta(uid, fila["nombre_completo"], cuenta)
                continue
            if uid in existentes:
                self.perfiles[uid] = uid
                self.res.conteos["perfiles_existentes"] += 1
                if uid in nuestros and existentes[uid] is None:
                    # turno_habitual is not synced: the Soporte cutover fills it
                    # and the source leaves it empty.
                    self._actualizar("perfiles", uid, uid, {
                        "rol": fila["rol"],
                        "activo": bool(fila.get("activo", True)),
                        "sabado_rotativo": bool(fila.get("sabado_rotativo", False)),
                    })
                continue
            if correo and correo in por_correo:
                self.perfiles[uid] = por_correo[correo]
                self.res.conteos["perfiles_existentes"] += 1
                self.res.reportar("perfiles", uid, "perfil_existente_por_correo", fila["nombre_completo"])
                continue
            nuevo = self._insertar(
                "perfiles",
                uid,
                "insert into horarios.perfiles (id, nombre_completo, correo, rol, activo, "
                "turno_habitual, sabado_rotativo, creado_en) values (cast(:id as uuid), :n, :c, :r, "
                ":a, :t, :s, coalesce(cast(:creado as timestamptz), now())) returning id",
                {
                    "id": uid,
                    "n": fila["nombre_completo"],
                    "c": fila["correo"],
                    "r": fila["rol"],
                    "a": bool(fila.get("activo", True)),
                    "t": fila.get("turno_habitual"),
                    "s": bool(fila.get("sabado_rotativo", False)),
                    "creado": fila.get("creado_en"),
                },
            )
            if nuevo is FALLO:
                self.perfiles[uid] = None
                continue
            self.perfiles[uid] = uid
            self._contar("perfiles", nuevo)
            self._registrar("perfiles", uid, uid)
        for uid, destino_nombre in fusionados:
            destino = por_nombre.get(destino_nombre)
            self.perfiles[uid] = self.perfiles.get(str(destino["id"])) if destino else None
            self.res.conteos["perfiles_fusionados"] += 1
            self.res.reportar(
                "perfiles", uid, "perfil_fusionado", f"→ {destino['nombre_completo'] if destino else '?'}"
            )

    def _cuenta(self, usuarios: list[Any], nombre: str, correo: str) -> list[int] | None:
        """Usuarios ids this backup perfil belongs to, or None when it is not
        an account holder. The correo match (Email or GoogleEmail) wins over
        the name rule."""
        if correo:
            por_correo = [
                int(u.Id)
                for u in usuarios
                if correo in {(u.Email or "").strip().lower(), (u.GoogleEmail or "").strip().lower()}
            ]
            if por_correo:
                return por_correo
        if normalizar(nombre) in self.reglas.cuentas:
            return [int(u.Id) for u in usuarios if nombres_compatibles(u.DisplayName, nombre)]
        return None

    def _perfil_de_cuenta(self, uid: str, nombre: str, candidatos: list[int]) -> str | None:
        """Perfil of the existing Usuarios account of this person (created with
        the same logic as a sign-in when it does not exist yet). The Usuarios
        row, and so its role, is never changed."""
        if len(candidatos) != 1:
            motivo = "cuenta_ambigua" if candidatos else "cuenta_no_encontrada"
            self.res.reportar("perfiles", uid, motivo, nombre)
            return None
        with Session(bind=self.conn, join_transaction_mode="create_savepoint") as db:
            usuario = db.get(Usuario, candidatos[0])
            assert usuario is not None
            perfil = str(ensure_perfil(db, usuario))
            db.commit()  # releases the savepoint only
        self.res.conteos["perfiles_de_cuenta"] += 1
        self.res.reportar("perfiles", uid, "perfil_de_cuenta_existente", f"{nombre} → Usuarios {candidatos[0]}")
        return perfil

    # ---- 2. catálogos -------------------------------------------------------

    def catalogos(self) -> None:
        self._ambientes()
        self._pcs()
        self._por_nombre(
            "docentes",
            self.docentes,
            "select id, nombres, apellidos from horarios.docentes",
            _clave_docente,
            "insert into horarios.docentes (nombres, apellidos, carnet, telefono, correo, activo) "
            "values (:nombres, :apellidos, :carnet, :telefono, :correo, coalesce(:activo, true)) returning id",
        )
        self._por_nombre(
            "materias",
            self.materias,
            "select id, nombre from horarios.materias",
            lambda f: normalizar(f.get("nombre")),
            "insert into horarios.materias (nombre, sigla, requiere_laboratorio, activo) values "
            "(:nombre, :sigla, coalesce(:requiere_laboratorio, true), coalesce(:activo, true)) returning id",
        )
        self._por_nombre(
            "carreras",
            self.carreras,
            "select id, nombre from horarios.carreras",
            lambda f: normalizar(f.get("nombre")),
            "insert into horarios.carreras (nombre, sigla, color, activo) values "
            "(:nombre, :sigla, coalesce(:color, '#64748b'), coalesce(:activo, true)) returning id",
        )
        self._por_nombre(
            "software",
            self.software,
            "select id, nombre from horarios.software",
            lambda f: normalizar(f.get("nombre")),
            "insert into horarios.software (nombre, licencia, uso, activo) values (:nombre, :licencia, "
            "coalesce(left(cast(:uso as text), 250), ''), coalesce(:activo, true)) returning id",
            ajustar=lambda p: p | {"licencia": p["licencia"] if p["licencia"] in LICENCIAS else "gratuita"},
        )
        if self.res.conteos["software_nuevos"]:
            self.res.reportar("software", "-", "columnas_sin_destino", SOFTWARE_SIN_DESTINO)
        self._por_codigo("sistemas_academicos", self.sistemas)
        self._por_codigo("tipos_reserva", self.tipos_reserva)
        for fila in self.filas("feriados"):
            nuevo = self._insertar(
                "feriados",
                fila["fecha"],
                "insert into horarios.feriados (fecha, descripcion) values (:fecha, :descripcion) "
                "on conflict (fecha) do nothing returning fecha",
                fila,
            )
            self._contar("feriados", nuevo)
            if nuevo not in (None, FALLO):
                self._registrar("feriados", fila["fecha"], fila["fecha"])
        self._vinculos("docente_materias", "materia_id", self.materias)
        self._vinculos("docente_carreras", "carrera_id", self.carreras)

    def _ambientes(self) -> None:
        actuales = {normalizar(f.codigo): int(f.id) for f in self._sql("select id, codigo from horarios.ambientes")}
        for fila in self.filas("ambientes"):
            codigo = normalizar(fila["codigo"])
            if codigo in actuales:
                self.ambientes[int(fila["id"])] = actuales[codigo]
                self.res.conteos["ambientes_existentes"] += 1
                continue
            nuevo = self._insertar(
                "ambientes",
                fila["id"],
                "insert into horarios.ambientes (codigo, nombre, tipo, capacidad, tipo_equipo, ubicacion, "
                "estado, color, orden) values (:codigo, :nombre, coalesce(:tipo, 'laboratorio'), "
                "coalesce(:capacidad, 0), :tipo_equipo, :ubicacion, coalesce(:estado, 'activo'), "
                "coalesce(:color, '#2563eb'), coalesce(:orden, 0)) returning id",
                {k: fila.get(k) for k in (
                    "codigo", "nombre", "tipo", "capacidad", "tipo_equipo", "ubicacion", "estado", "color", "orden"
                )},
            )
            if nuevo is FALLO:
                continue
            self.ambientes[int(fila["id"])] = int(nuevo)
            actuales[codigo] = int(nuevo)
            self._contar("ambientes", nuevo)
            self._registrar("ambientes", fila["id"], nuevo)

    def _pcs(self) -> None:
        actuales = {
            (int(f.ambiente_id), normalizar(f.etiqueta)): (int(f.id), str(f.estado))
            for f in self._sql("select id, ambiente_id, etiqueta, estado from horarios.ambiente_pcs")
        }
        for fila in self.filas("ambiente_pcs"):
            self.etiquetas_pc[int(fila["id"])] = str(fila["etiqueta"])
            ambiente = self.ambientes.get(int(fila["ambiente_id"]))
            pc = actuales.get((ambiente, normalizar(fila["etiqueta"]))) if ambiente else None
            if pc is None:
                self.res.conteos["ambiente_pcs_sin_match"] += 1
                self.res.reportar("ambiente_pcs", fila["id"], "pc_sin_match", fila["etiqueta"])
                continue
            self.pcs[int(fila["id"])] = pc
            self.res.conteos["ambiente_pcs_existentes"] += 1

    def _por_nombre(
        self,
        tabla: str,
        mapa: dict[int, int],
        sql_actuales: str,
        clave: Any,
        sql_insert: str,
        ajustar: Any = None,
    ) -> None:
        actuales: dict[str, int] = {}
        for f in self._sql(sql_actuales).mappings():
            actuales.setdefault(clave(f), int(f["id"]))
        for fila in self.filas(tabla):
            k = clave(fila)
            if k in actuales:
                mapa[int(fila["id"])] = actuales[k]
                self.res.conteos[f"{tabla}_existentes"] += 1
                continue
            params = {c: fila.get(c) for c in ("nombres", "apellidos", "carnet", "telefono", "correo", "activo",
                                                "nombre", "sigla", "requiere_laboratorio", "color", "licencia",
                                                "uso")}
            if ajustar is not None:
                params = ajustar(params)
            nuevo = self._insertar(tabla, fila["id"], sql_insert, params)
            if nuevo is FALLO:
                continue
            mapa[int(fila["id"])] = int(nuevo)
            actuales[k] = int(nuevo)
            self._contar(tabla, nuevo)
            self._registrar(tabla, fila["id"], nuevo)

    def _por_codigo(self, tabla: str, mapa: dict[int, int]) -> None:
        actuales = {normalizar(f.codigo): int(f.id) for f in self._sql(f"select id, codigo from horarios.{tabla}")}
        for fila in self.filas(tabla):
            destino = actuales.get(normalizar(fila.get("codigo")))
            if destino is None:
                self.res.reportar(tabla, fila["id"], "sin_equivalente", fila.get("codigo"))
                continue
            mapa[int(fila["id"])] = destino

    def _vinculos(self, tabla: str, columna: str, mapa: dict[int, int]) -> None:
        for fila in self.filas(tabla):
            docente = self.docentes.get(int(fila["docente_id"]))
            otro = mapa.get(int(fila[columna]))
            origen_id = f"{fila['docente_id']}:{fila[columna]}"
            if docente is None or otro is None:
                self.res.conteos[f"{tabla}_omitidos"] += 1
                self.res.reportar(tabla, origen_id, "padre_omitido", "")
                continue
            nuevo = self._insertar(
                tabla,
                origen_id,
                f"insert into horarios.{tabla} (docente_id, {columna}) values (:d, :o) "
                "on conflict do nothing returning docente_id",
                {"d": docente, "o": otro},
            )
            self._contar(tabla, nuevo)
            if nuevo not in (None, FALLO):
                self._registrar(tabla, origen_id, f"{docente}:{otro}")

    # ---- 3. cadena del horario académico -----------------------------------

    def horario_academico(self, directorio: Path) -> None:
        faltan = [a for a in ARCHIVOS_FECHAS if not (directorio / a).is_file()]
        if faltan:
            self.res.reportar(
                "horario_academico",
                "-",
                "cadena_horario_omitida",
                "cadena del horario académico omitida: faltan " + ", ".join(faltan),
            )
            return
        antes = Counter(self.res.conteos)
        try:
            with self.conn.begin_nested():
                self._cadena_horario()
                # Fire the deferred clash checks now, with every row in place.
                self._sql("set constraints all immediate")
        except DBAPIError as exc:
            self.res.conteos = antes
            self.res.conteos["cadena_horario_rechazada"] += 1
            self.res.reportar("horario_academico", "-", "cadena_horario_rechazada", _mensaje(exc))

    def _cadena_horario(self) -> None:
        self._borrar_ausentes()
        asignaciones = self._cadena(
            "asignaciones",
            "insert into horarios.asignaciones (sistema_id, docente_id, materia_id, carrera_id, grupo, "
            "fecha_inicio, fecha_fin, observacion, creado_por, creado_en) values (:sistema_id, :docente_id, "
            ":materia_id, :carrera_id, :grupo, :fecha_inicio, :fecha_fin, :observacion, "
            "cast(:creado_por as uuid), coalesce(cast(:creado_en as timestamptz), now())) returning id",
            lambda f: {
                "sistema_id": self.sistemas.get(int(f["sistema_id"])),
                "docente_id": self.docentes.get(int(f["docente_id"])),
                "materia_id": self.materias.get(int(f["materia_id"])),
                "carrera_id": self.carreras.get(int(f["carrera_id"])),
                "grupo": f.get("grupo"),
                "fecha_inicio": f["fecha_inicio"],
                "fecha_fin": f["fecha_fin"],
                "observacion": f.get("observacion"),
                "creado_por": self._perfil(f.get("creado_por"), "asignaciones", f["id"]),
                "creado_en": f.get("creado_en"),
            },
            obligatorias=("sistema_id", "docente_id", "materia_id", "carrera_id"),
        )
        horarios = self._cadena(
            "asignacion_horarios",
            "insert into horarios.asignacion_horarios (asignacion_id, dia_semana, hora_inicio, hora_fin, "
            "ambiente_id) values (:asignacion_id, :dia_semana, :hora_inicio, :hora_fin, :ambiente_id) returning id",
            lambda f: {
                "asignacion_id": asignaciones.get(str(f["asignacion_id"])),
                "dia_semana": f["dia_semana"],
                "hora_inicio": f["hora_inicio"],
                "hora_fin": f["hora_fin"],
                "ambiente_id": self.ambientes.get(int(f["ambiente_id"])),
            },
            obligatorias=("asignacion_id", "ambiente_id"),
        )
        self._fechas("asignacion_fechas", "asignacion_id", asignaciones)
        reservas = self._cadena(
            "reservas",
            "insert into horarios.reservas (tipo_id, titulo, descripcion, responsable, carrera_id, creado_por, "
            "creado_en, categoria) values (:tipo_id, :titulo, :descripcion, :responsable, :carrera_id, "
            "cast(:creado_por as uuid), coalesce(cast(:creado_en as timestamptz), now()), :categoria) returning id",
            lambda f: {
                "tipo_id": self.tipos_reserva.get(int(f["tipo_id"])),
                "titulo": f["titulo"],
                "descripcion": f.get("descripcion"),
                "responsable": f.get("responsable"),
                "carrera_id": self.carreras.get(int(f["carrera_id"])) if f.get("carrera_id") else None,
                "creado_por": self._perfil(f.get("creado_por"), "reservas", f["id"]),
                "creado_en": f.get("creado_en"),
                "categoria": f.get("categoria"),
            },
            obligatorias=("tipo_id",),
        )
        self._cadena(
            "reserva_horarios",
            "insert into horarios.reserva_horarios (reserva_id, ambiente_id, fecha, hora_inicio, hora_fin) "
            "values (:reserva_id, :ambiente_id, :fecha, :hora_inicio, :hora_fin) returning id",
            lambda f: {
                "reserva_id": reservas.get(str(f["reserva_id"])),
                "ambiente_id": self.ambientes.get(int(f["ambiente_id"])),
                "fecha": f["fecha"],
                "hora_inicio": f["hora_inicio"],
                "hora_fin": f["hora_fin"],
            },
            obligatorias=("reserva_id", "ambiente_id"),
        )
        cesiones = self._cadena(
            "cesiones",
            "insert into horarios.cesiones (asignacion_horario_id, docente_receptor_id, carrera_receptor_id, "
            "materia_receptor, motivo, creado_por, creado_en, aula_destino, lote) values "
            "(:asignacion_horario_id, :docente_receptor_id, :carrera_receptor_id, :materia_receptor, :motivo, "
            "cast(:creado_por as uuid), coalesce(cast(:creado_en as timestamptz), now()), :aula_destino, "
            "coalesce(cast(:lote as uuid), gen_random_uuid())) returning id",
            lambda f: {
                "asignacion_horario_id": horarios.get(str(f["asignacion_horario_id"])),
                "docente_receptor_id": self.docentes.get(int(f["docente_receptor_id"])),
                "carrera_receptor_id": (
                    self.carreras.get(int(f["carrera_receptor_id"])) if f.get("carrera_receptor_id") else None
                ),
                "materia_receptor": f.get("materia_receptor"),
                "motivo": f["motivo"],
                "creado_por": self._perfil(f.get("creado_por"), "cesiones", f["id"]),
                "creado_en": f.get("creado_en"),
                "aula_destino": f.get("aula_destino"),
                "lote": f.get("lote"),
            },
            obligatorias=("asignacion_horario_id", "docente_receptor_id"),
        )
        self._fechas("cesion_fechas", "cesion_id", cesiones)
        self._cadena(
            "reubicaciones",
            "insert into horarios.reubicaciones (asignacion_horario_id, fecha, ambiente_destino_id, hora_inicio, "
            "hora_fin, motivo, reserva_id, cesion_id, creado_por, creado_en, aula_destino) values "
            "(:asignacion_horario_id, :fecha, :ambiente_destino_id, :hora_inicio, :hora_fin, :motivo, "
            ":reserva_id, :cesion_id, cast(:creado_por as uuid), coalesce(cast(:creado_en as timestamptz), now()), "
            ":aula_destino) returning id",
            lambda f: {
                "asignacion_horario_id": horarios.get(str(f["asignacion_horario_id"])),
                "fecha": f["fecha"],
                "ambiente_destino_id": (
                    self.ambientes.get(int(f["ambiente_destino_id"])) if f.get("ambiente_destino_id") else None
                ),
                "hora_inicio": f.get("hora_inicio"),
                "hora_fin": f.get("hora_fin"),
                "motivo": f["motivo"],
                "reserva_id": reservas.get(str(f["reserva_id"])) if f.get("reserva_id") else None,
                "cesion_id": cesiones.get(str(f["cesion_id"])) if f.get("cesion_id") else None,
                "creado_por": self._perfil(f.get("creado_por"), "reubicaciones", f["id"]),
                "creado_en": f.get("creado_en"),
                "aula_destino": f.get("aula_destino"),
            },
            obligatorias=("asignacion_horario_id",),
            opcionales_con_origen=("reserva_id", "cesion_id"),
        )

    def _borrar_ausentes(self) -> None:
        """Delete the schedule-chain rows this importer created whose source row
        is gone, children first. A table absent from the export is left alone."""
        for tabla in CADENA_HIJOS_PRIMERO:
            if tabla not in self.tablas:
                continue
            columna = PADRE_DE_FECHAS.get(tabla)
            vigentes = {
                f"{f[columna]}:{f['fecha']}" if columna else str(f["id"]) for f in self.filas(tabla)
            }
            for oid, destino in sorted(self._registro(tabla).items()):
                if oid in vigentes:
                    continue
                if columna:
                    padre, fecha = destino.split(":", 1)
                    sql = (
                        f"delete from horarios.{tabla} where {columna} = :p and fecha = cast(:f as date) "
                        f"returning {columna}"
                    )
                    params: dict[str, Any] = {"p": int(padre), "f": fecha}
                else:
                    sql = f"delete from horarios.{tabla} where id = :p returning id"
                    params = {"p": int(destino)}
                if self._insertar(tabla, oid, sql, params) is FALLO:
                    continue
                # Also when a cascade already removed the row: the source row is gone.
                self._sql(
                    "delete from horarios.migracion_origen where origen = :o and origen_id = :oi",
                    {"o": ORIGEN + tabla, "oi": oid},
                )
                self.res.conteos[f"{tabla}_borrados"] += 1
                self.res.reportar(tabla, oid, "borrada_en_origen", f"horarios.{tabla} {destino}")

    def _cadena(
        self,
        tabla: str,
        sql: str,
        armar: Any,
        obligatorias: Iterable[str],
        opcionales_con_origen: Iterable[str] = (),
        actualizar: bool = True,
    ) -> dict[str, str]:
        """Insert the rows of `tabla` not migrated yet and, when `actualizar`,
        bring source edits into the ones already migrated; returns backup id →
        target id."""
        obligatorias = tuple(obligatorias)
        opcionales_con_origen = tuple(opcionales_con_origen)
        mapa = self._registro(tabla)
        for fila in self.filas(tabla):
            oid = str(fila["id"])
            if oid in mapa:
                self.res.conteos[f"{tabla}_existentes"] += 1
                if actualizar:
                    params = armar(fila)
                    if not _faltan(fila, params, obligatorias, opcionales_con_origen):
                        self._actualizar(tabla, oid, mapa[oid], params)
                continue
            params = armar(fila)
            faltan = _faltan(fila, params, obligatorias, opcionales_con_origen)
            if faltan:
                self.res.conteos[f"{tabla}_omitidos"] += 1
                self.res.reportar(tabla, oid, "padre_omitido", ", ".join(faltan))
                continue
            nuevo = self._insertar(tabla, oid, sql, params)
            if nuevo is FALLO:
                continue
            mapa[oid] = str(nuevo)
            self._contar(tabla, nuevo)
            self._registrar(tabla, oid, nuevo)
        return mapa

    def _fechas(self, tabla: str, columna: str, padres: dict[str, str]) -> None:
        for fila in self.filas(tabla):
            oid = f"{fila[columna]}:{fila['fecha']}"
            padre = padres.get(str(fila[columna]))
            if padre is None:
                self.res.conteos[f"{tabla}_omitidos"] += 1
                self.res.reportar(tabla, oid, "padre_omitido", columna)
                continue
            nuevo = self._insertar(
                tabla,
                oid,
                f"insert into horarios.{tabla} ({columna}, fecha) values (:p, :f) "
                f"on conflict do nothing returning {columna}",
                {"p": int(padre), "f": fila["fecha"]},
            )
            self._contar(tabla, nuevo)
            if nuevo not in (None, FALLO):
                self._registrar(tabla, oid, f"{padre}:{fila['fecha']}")

    # ---- 4. sábados, rotación y turnos -------------------------------------

    def sabados(self) -> None:
        nuestros = self._registro("sabados")
        for fila in self.filas("sabados"):
            self._sabado(fila["fecha"], fila.get("nota"), nuestros)
        for fila in self.filas("sabado_horarios"):
            oid = f"{fila['fecha']}:{fila['turno']}"
            self._sabado(fila["fecha"], None, nuestros)
            nuevo = self._insertar(
                "sabado_horarios",
                oid,
                "insert into horarios.sabado_horarios (fecha, turno, hora_inicio, hora_fin) values "
                "(:fecha, :turno, :hora_inicio, :hora_fin) on conflict do nothing returning fecha",
                fila,
            )
            self._contar("sabado_horarios", nuevo)
            if nuevo not in (None, FALLO):
                self._registrar("sabado_horarios", oid, oid)
        for fecha in sorted({str(f["fecha"]) for f in self.filas("rotacion_sabados")}):
            self._sabado(fecha, None, nuestros)

        rotacion = self._registro("rotacion_sabados")
        for fila in self.filas("rotacion_sabados"):
            oid = str(fila["id"])
            if oid in rotacion:
                self.res.conteos["rotacion_sabados_existentes"] += 1
                continue
            auxiliar = self._perfil(fila["auxiliar_id"], "rotacion_sabados", oid)
            if auxiliar is None:
                self._sin_perfil_obligatorio("rotacion_sabados", oid, fila["auxiliar_id"])
                continue
            nuevo = self._insertar(
                "rotacion_sabados",
                oid,
                "insert into horarios.rotacion_sabados (fecha, auxiliar_id, turno, creado_en) values "
                "(:f, cast(:a as uuid), :t, coalesce(cast(:c as timestamptz), now())) "
                "on conflict (fecha, auxiliar_id) do nothing returning id",
                {"f": fila["fecha"], "a": auxiliar, "t": fila["turno"], "c": fila.get("creado_en")},
            )
            self._contar("rotacion_sabados", nuevo)
            if nuevo not in (None, FALLO):
                self._registrar("rotacion_sabados", oid, nuevo)
            if fila.get("nota"):
                self.res.reportar("rotacion_sabados", oid, "nota_sin_destino", fila["nota"])

        registrados = self._registro("turnos_programados")
        for fila in self.filas("turnos_programados"):
            oid = str(fila["id"])
            if oid in registrados:
                self.res.conteos["turnos_programados_existentes"] += 1
                continue
            perfil = self._perfil(fila["perfil_id"], "turnos_programados", oid)
            if perfil is None:
                self._sin_perfil_obligatorio("turnos_programados", oid, fila["perfil_id"])
                continue
            nuevo = self._insertar(
                "turnos_programados",
                oid,
                "insert into horarios.turnos_programados (perfil_id, turno, desde, creado_por, creado_en) "
                "values (cast(:p as uuid), :t, :d, cast(:cp as uuid), coalesce(cast(:c as timestamptz), now())) "
                "on conflict (perfil_id, desde) do nothing returning id",
                {
                    "p": perfil,
                    "t": fila["turno"],
                    "d": fila["desde"],
                    "cp": self._perfil(fila.get("creado_por"), "turnos_programados", oid),
                    "c": fila.get("creado_en"),
                },
            )
            self._contar("turnos_programados", nuevo)
            if nuevo not in (None, FALLO):
                self._registrar("turnos_programados", oid, nuevo)

    def _sabado(self, fecha: str, nota: str | None, nuestros: dict[str, str]) -> None:
        nuevo = self._insertar(
            "sabados",
            fecha,
            "insert into horarios.sabados (fecha, nota) values (:f, :n) on conflict (fecha) do nothing returning fecha",
            {"f": fecha, "n": nota},
        )
        if nuevo in (None, FALLO):
            if nota and str(fecha) in nuestros:
                # A date this importer only ensured earlier gets its note now.
                self._sql(
                    "update horarios.sabados set nota = :n where fecha = :f and nota is null",
                    {"f": fecha, "n": nota},
                )
            if nuevo is None:
                self.res.conteos["sabados_existentes"] += 1
            return
        self.res.conteos["sabados_nuevos"] += 1
        self._registrar("sabados", fecha, fecha)
        nuestros[str(fecha)] = str(fecha)

    def _sin_perfil_obligatorio(self, tabla: str, oid: str, uid: Any) -> None:
        self.res.conteos[f"{tabla}_omitidos"] += 1
        self.res.reportar(tabla, oid, "perfil_omitido_referencia_obligatoria", uid)

    # ---- 5. atenciones ------------------------------------------------------

    def atenciones(self) -> None:
        registrados = self._registro("atenciones")
        software = {
            normalizar(f.nombre): int(f.id) for f in self._sql("select id, nombre from horarios.software")
        }
        fallas = self._fallas()
        sin_software: Counter[str] = Counter()
        for fila in self.filas("atenciones"):
            oid = str(fila["id"])
            if oid in registrados:
                self.res.conteos["atenciones_existentes"] += 1
                self._completar_atencion(fila, registrados[oid], software, fallas, sin_software)
                continue
            params = self._armar_atencion(fila, software, fallas, sin_software)
            nuevo = self._insertar(
                "atenciones",
                oid,
                "insert into horarios.atenciones (ambiente_id, pc_id, docente_id, solicitante, tipo, descripcion, "
                "prioridad, estado, auxiliar_id, creado_en, resuelto_por, resuelto_en, actualizado_en, alcance, "
                "solucion, lote, colaboradores, detalles, fallas, falla_otra, pieza, estado_anterior, estado_final) "
                "values (:ambiente_id, :pc_id, :docente_id, :solicitante, :tipo, :descripcion, :prioridad, "
                ":estado, cast(:auxiliar_id as uuid), cast(:creado_en as timestamptz), cast(:resuelto_por as uuid), "
                "cast(:resuelto_en as timestamptz), coalesce(cast(:actualizado_en as timestamptz), now()), "
                ":alcance, :solucion, cast(:lote as uuid), cast(:colaboradores as uuid[]), "
                "cast(:detalles as jsonb), cast(:fallas as bigint[]), :falla_otra, :pieza, :estado_anterior, "
                ":estado_final) returning id",
                params,
            )
            if nuevo is FALLO:
                continue
            self._contar("atenciones", nuevo)
            self._registrar("atenciones", oid, nuevo)
        for nombre, total in sorted(sin_software.items()):
            self.res.reportar("atenciones", "-", "programa_sin_catalogo", f"{nombre} ({total})")

    def _fallas(self) -> dict[int, int]:
        """Source fallas_pc id → target fallas_pc id, by normalized nombre."""
        destino = {normalizar(f.nombre): int(f.id) for f in self._sql("select id, nombre from horarios.fallas_pc")}
        return {
            int(f["id"]): destino[normalizar(f.get("nombre"))]
            for f in self.filas("fallas_pc")
            if normalizar(f.get("nombre")) in destino
        }

    def _mapear_fallas(self, fila: Mapping[str, Any], fallas: dict[int, int]) -> list[int]:
        """Target fallas of an atencion; ids with no target falla are reported."""
        ids: list[int] = []
        sin: list[str] = []
        for falla in fila.get("fallas") or []:
            destino = fallas.get(int(falla))
            if destino is None:
                sin.append(str(falla))
            elif destino not in ids:
                ids.append(destino)
        if sin:
            self.res.reportar("atenciones", fila["id"], "fallas_sin_catalogo", ", ".join(sin))
        return ids

    @staticmethod
    def _software_ids(
        detalles: Mapping[str, Any], software: dict[str, int], sin_software: Counter[str]
    ) -> list[int]:
        """Target software ids of the comma-separated `programas` names."""
        ids: list[int] = []
        for nombre in str(detalles.get("programas") or "").split(","):
            nombre = nombre.strip()
            if not nombre:
                continue
            encontrado = software.get(normalizar(nombre))
            if encontrado is None:
                sin_software[nombre] += 1
            elif encontrado not in ids:
                ids.append(encontrado)
        return ids

    def _completar_atencion(
        self,
        fila: dict[str, Any],
        destino_id: str,
        software: dict[str, int],
        fallas: dict[int, int],
        sin_software: Counter[str],
    ) -> None:
        """Fill the fallas and software of an atencion imported before they
        could be mapped (or edited since in the source)."""
        oid = str(fila["id"])
        ids_fallas = self._mapear_fallas(fila, fallas)
        detalles = dict(fila.get("detalles") or {})
        ids_software = self._software_ids(detalles, software, sin_software) if "software_ids" in detalles else []
        actual = self._sql(
            "select fallas, detalles -> 'software_ids' as software_ids from horarios.atenciones where id = :i",
            {"i": int(destino_id)},
        ).first()
        if actual is None:
            return
        cambios: dict[str, str] = {}
        if [int(f) for f in actual.fallas or []] != ids_fallas:
            cambios["fallas"] = "fallas = cast(:fallas as bigint[])"
        if ids_software and actual.software_ids != ids_software:
            cambios["software_ids"] = "detalles = jsonb_set(detalles, '{software_ids}', cast(:software as jsonb))"
        if not cambios:
            return
        hecho = self._insertar(
            "atenciones",
            oid,
            "update horarios.atenciones set " + ", ".join(cambios.values()) + " where id = :i returning id",
            {"i": int(destino_id), "fallas": ids_fallas, "software": json.dumps(ids_software)},
        )
        if hecho is FALLO or hecho is None:
            return
        self.res.conteos["atenciones_actualizados"] += 1
        self.res.reportar("atenciones", oid, "actualizada_en_origen", ", ".join(cambios))

    def _armar_atencion(
        self,
        fila: dict[str, Any],
        software: dict[str, int],
        fallas: dict[int, int],
        sin_software: Counter[str],
    ) -> dict[str, Any]:
        oid = str(fila["id"])
        migracion: dict[str, Any] = {
            "origen": ORIGEN + "atenciones",
            "id": oid,
            "fuera_de_turno": bool(fila.get("fuera_de_turno")),
        }
        ambiente = self.ambientes.get(int(fila["ambiente_id"])) if fila.get("ambiente_id") else None
        pc_id = None
        if fila.get("pc_id"):
            pc = self.pcs.get(int(fila["pc_id"]))
            etiqueta = self.etiquetas_pc.get(int(fila["pc_id"]), str(fila["pc_id"]))
            if pc is None:
                migracion["pc"] = etiqueta
                self.res.conteos["atenciones_pc_sin_match"] += 1
            elif pc[1] != "operativa" and fila["tipo"] not in TIPOS_SIN_PC_ACTIVA:
                migracion["pc"] = etiqueta
                self.res.conteos["atenciones_pc_no_operativa"] += 1
                self.res.reportar("atenciones", oid, "pc_no_operativa", etiqueta)
            else:
                pc_id = pc[0]
        docente = None
        if fila.get("docente_id"):
            docente = self.docentes.get(int(fila["docente_id"]))
            if docente is None:
                self.res.reportar("atenciones", oid, "docente_sin_match", fila["docente_id"])
        auxiliar = self._perfil(fila.get("auxiliar_id"), "atenciones", oid)
        resuelto_por = self._perfil(fila.get("resuelto_por"), "atenciones", oid)
        colaboradores: list[str] = []
        for uid in fila.get("colaboradores") or []:
            destino = self._perfil(uid, "atenciones", oid)
            if destino and destino != auxiliar and destino not in colaboradores:
                colaboradores.append(destino)
        ids_fallas = self._mapear_fallas(fila, fallas)

        detalles = dict(fila.get("detalles") or {})
        if "software_ids" in detalles:
            ids = self._software_ids(detalles, software, sin_software)
            if ids:
                detalles["software_ids"] = ids
            else:
                del detalles["software_ids"]
        detalles["migracion"] = migracion
        return {
            "ambiente_id": ambiente,
            "pc_id": pc_id,
            "docente_id": docente,
            "solicitante": fila.get("solicitante"),
            "tipo": fila["tipo"],
            "descripcion": fila["descripcion"],
            "prioridad": fila.get("prioridad") or 2,
            "estado": fila.get("estado") or "resuelto",
            "auxiliar_id": auxiliar,
            "creado_en": fila["creado_en"],
            "resuelto_por": resuelto_por,
            "resuelto_en": fila.get("resuelto_en"),
            "actualizado_en": fila.get("actualizado_en"),
            "alcance": fila.get("alcance") or "individual",
            "solucion": fila.get("solucion"),
            "lote": fila.get("lote"),
            "colaboradores": colaboradores,
            "detalles": json.dumps(detalles, ensure_ascii=False),
            "fallas": ids_fallas,
            "falla_otra": fila.get("falla_otra"),
            "pieza": fila.get("pieza"),
            "estado_anterior": fila.get("estado_anterior"),
            "estado_final": fila.get("estado_final"),
        }

    # ---- 6. objetos perdidos ------------------------------------------------

    def objetos_perdidos(self) -> None:
        registrados = self._registro("objetos_perdidos")
        for fila in self.filas("objetos_perdidos"):
            oid = str(fila["id"])
            if oid in registrados:
                self.res.conteos["objetos_perdidos_existentes"] += 1
                continue
            ambiente = self.ambientes.get(int(fila["ambiente_id"])) if fila.get("ambiente_id") else None
            if ambiente is None:
                self.res.conteos["objetos_perdidos_omitidos"] += 1
                self.res.reportar("objetos_perdidos", oid, "padre_omitido", "ambiente_id")
                continue
            descripcion = fila.get("descripcion")
            if fila.get("foto_path"):
                descripcion = f"{descripcion}\n{MARCA_FOTO}" if descripcion else MARCA_FOTO
                self.res.reportar("objetos_perdidos", oid, "foto_no_disponible", fila["foto_path"])
            nuevo = self._insertar(
                "objetos_perdidos",
                oid,
                "insert into horarios.objetos_perdidos (nombre, descripcion, ambiente_id, encontrado_en, "
                "encontrado_por, foto_path, creado_en) values (:n, :d, :a, cast(:e as timestamptz), "
                "cast(:p as uuid), :f, coalesce(cast(:c as timestamptz), now())) returning id",
                {
                    "n": fila["nombre"],
                    "d": descripcion,
                    "a": ambiente,
                    "e": fila.get("encontrado_en"),
                    "p": self._perfil(fila.get("encontrado_por"), "objetos_perdidos", oid),
                    "f": fila.get("foto_path"),
                    "c": fila.get("creado_en"),
                },
            )
            if nuevo is FALLO:
                continue
            if fila.get("estado") not in (None, "en_custodia"):
                self.res.reportar("objetos_perdidos", oid, "estado_no_migrado", fila["estado"])
            self._contar("objetos_perdidos", nuevo)
            self._registrar("objetos_perdidos", oid, nuevo)


    # ---- 7. cierres de turno ----------------------------------------------

    def reportes_turno(self) -> None:
        fotos = 0

        def armar(f: dict[str, Any]) -> dict[str, Any]:
            nonlocal fotos
            fotos += 1 if f.get("foto_path") else 0
            # hora_*_turno, minutos_retraso, turno_realizado and pcs_baja are
            # computed by the target triggers from fecha/turno/creado_en.
            return {
                "fecha": f["fecha"],
                "turno": f["turno"],
                "auxiliar_id": self._perfil(f.get("auxiliar_id"), "reportes_turno", f["id"]),
                "novedades": f.get("novedades"),
                "creado_en": f.get("creado_en"),
                "actualizado_en": f.get("actualizado_en"),
            }

        reportes = self._cadena(
            "reportes_turno",
            "insert into horarios.reportes_turno (fecha, turno, auxiliar_id, novedades, creado_en, actualizado_en, "
            "estado, validado_en) values (:fecha, :turno, cast(:auxiliar_id as uuid), :novedades, "
            "coalesce(cast(:creado_en as timestamptz), now()), "
            "coalesce(cast(:actualizado_en as timestamptz), cast(:creado_en as timestamptz), now()), 'validado', "
            "coalesce(cast(:actualizado_en as timestamptz), cast(:creado_en as timestamptz), now())) returning id",
            armar,
            obligatorias=(),
            actualizar=False,
        )
        if fotos:
            self.res.reportar(
                "reportes_turno", "-", "foto_no_disponible", f"{fotos} fotos quedaron en el almacenamiento anterior"
            )
        self._cadena(
            "reporte_tareas",
            "insert into horarios.reporte_tareas (reporte_id, ambiente_id, descripcion, hecha, hecha_por, hecha_en, "
            "creado_en) values (:reporte_id, :ambiente_id, :descripcion, coalesce(:hecha, false), "
            "cast(:hecha_por as uuid), cast(:hecha_en as timestamptz), "
            "coalesce(cast(:creado_en as timestamptz), now())) returning id",
            lambda f: {
                "reporte_id": reportes.get(str(f["reporte_id"])),
                "ambiente_id": self.ambientes.get(int(f["ambiente_id"])) if f.get("ambiente_id") else None,
                "descripcion": f["descripcion"],
                "hecha": f.get("hecha"),
                "hecha_por": self._perfil(f.get("hecha_por"), "reporte_tareas", f["id"]),
                "hecha_en": f.get("hecha_en"),
                "creado_en": f.get("creado_en"),
            },
            obligatorias=("reporte_id",),
            opcionales_con_origen=("ambiente_id",),
            actualizar=False,
        )


def importar(conn: Connection, directorio: Path, aplicar: bool, reglas: Reglas = REGLAS) -> Resultado:
    """Run the whole import on `conn` in load order. The caller owns the
    transaction: commit after an applied run, roll back for a dry-run."""
    res = Resultado(aplicado=aplicar)
    tablas, ignorados = leer_backup(directorio)
    for nombre in ignorados:
        res.reportar("archivos", nombre, "archivo_no_es_tabla", "no es una lista de filas: ignorado")
    for tabla in TABLAS_NO_IMPORTADAS:
        if tabla in tablas:
            res.reportar("archivos", f"{tabla}.json", "tabla_no_importada", f"{len(tablas[tabla])} filas: no se importa")
    imp = Importador(conn, tablas, res, reglas)
    imp.perfiles_()
    imp.catalogos()
    imp.horario_academico(directorio)
    imp.sabados()
    imp.atenciones()
    imp.objetos_perdidos()
    imp.reportes_turno()
    return res
