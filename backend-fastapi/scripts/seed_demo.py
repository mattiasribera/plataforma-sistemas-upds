"""Invented data for the public portfolio demo (docs/DEMO.md).

Run on a database migrated with `alembic upgrade head` (which already ships the
catalogs: labs, PCs, software, docentes, materias, bloques...). It adds the demo
accounts of `app/services/demo.py` plus a small invented team, and enough
activity for every main screen to show content: Soporte areas and tickets over
the last six months, technician shifts, lab assignments and events, auxiliar shifts
with their closing reports, lab atenciones, substitutions, loans, lost items,
assets, supplies, renewals and maintenance plans. Every date is relative to
today (America/La_Paz), so the demo always looks current; every person is made
up (on the reserved demo.upds.test domain).

Idempotent: a database that already holds the demo Jefe is left untouched.
Refuses to run unless DEMO_MODE=true is set in its environment, and refuses a
database that has users but no demo Jefe (never seed a real one). Run from
backend-fastapi/:

    DEMO_MODE=true DATABASE_URL=postgresql+psycopg://... python scripts/seed_demo.py

DEMO_PASSWORD (optional, default `demo-upds`) is the password of every demo
account for the normal email + password login; it is public on purpose.
"""

import os
import random
import sys
from datetime import UTC, date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import bcrypt
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Connection

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.services.demo import CUENTAS_DEMO, DOMINIO_DEMO, EMAIL_MARCADOR

ZONA = ZoneInfo("America/La_Paz")
PASSWORD_DEMO = "demo-upds"
# Weeks the current semester's lab classes have been running.
SEMANAS = 6
# Months of past activity (the current one included). The Soporte dashboard's
# "Últimos 6 meses" trend and the "Últimos 3 meses" comparison both read from the
# 1st of the month five months back, and so does the labs' "Tendencia del año".
MESES_HISTORIA = 6


def exigir_modo_demo(script: str) -> None:
    if os.environ.get("DEMO_MODE", "").strip().lower() not in ("1", "true", "yes"):
        sys.exit(f"{script}: refusing to run: set DEMO_MODE=true (demo databases only)")


# (email local part, name, Soporte role, estado, dashboard, turno habitual, sabado rotativo)
EQUIPO = [
    ("diego.arce", "Diego Arce Flores", "Tecnico", "Disponible", False, None, False),
    ("lucia.pinto", "Lucía Pinto Rojas", "Tecnico", "Ausente", False, None, False),
    ("andres.vargas", "Andrés Vargas Soliz", "Encargado", "Ausente", False, "T", False),
    ("paola.suarez", "Paola Suárez Montaño", "Auxiliar", "Ausente", False, "MD", True),
    ("joel.cuellar", "Joel Cuéllar Ibáñez", "Auxiliar", "Ausente", False, "T", True),
    (
        "rocio.aguilera",
        "Rocío Aguilera Terceros",
        "Auxiliar",
        "Ausente",
        False,
        "N",
        False,
    ),
    ("daniela.coca", "Daniela Coca Antelo", "Decano", "Ausente", False, None, False),
]
# Turno habitual of the demo accounts that work lab shifts.
TURNO_DEMO = {"encargado": "M", "auxiliar": "M"}

GRUPOS_PADRES = [
    (1, "Administrativos", "administrativos", 1),
    (2, "Académicos", "academicos", 2),
    (3, "Instituciones", "extras", 3),
]
GRUPOS = [
    (1, 1, "Finanzas", "finanzas"),
    (2, 1, "Servicios al estudiante", "servicios-estudiante"),
    (3, 2, "Facultad de Ingeniería", "facultad-ingenieria"),
    (4, 2, "Facultad de Ciencias Sociales", "facultad-sociales"),
]
# (id, grupo padre, grupo, name, code, criticidad 1..3)
AREAS = [
    (1, 1, 1, "Contabilidad", "contabilidad", 2),
    (2, 1, 1, "Caja", "caja", 3),
    (3, 1, 2, "Registro e Inscripciones", "registro", 3),
    (4, 1, 2, "Bienestar Estudiantil", "bienestar", 1),
    (5, 1, None, "Biblioteca", "biblioteca", 2),
    (6, 1, None, "Rectorado", "rectorado", 3),
    (7, 2, 3, "Ingeniería de Sistemas", "ing-sistemas", 2),
    (8, 2, 3, "Ingeniería Comercial", "ing-comercial", 1),
    (9, 2, 4, "Derecho", "derecho", 1),
    (10, 2, 4, "Psicología", "psicologia", 1),
    (11, 3, None, "Centro de Idiomas", "idiomas", 1),
]
# Who asked (Atenciones.UsuarioSolicitante codes) and the people named in notes.
TIPOS_SOLICITANTE = ["ADM", "ADM", "ADM", "DOC", "DOC", "EST", "BEC"]
SOLICITANTES = [
    "Lic. Romero",
    "Ing. Salvatierra",
    "Sra. Gutiérrez",
    "Dra. Méndez",
    "Lic. Chávez",
    "Sr. Hurtado",
    "Ing. Peña",
    "Lic. Arteaga",
    "Sra. Justiniano",
    "Dr. Velasco",
]
# (categoria, descripcion, solucion)
TICKETS = [
    (
        "Hardware",
        "La PC no enciende después del corte de luz",
        "Se reemplazó la fuente de poder",
    ),
    ("Hardware", "El monitor parpadea y se apaga", "Se cambió el cable de video"),
    (
        "Impresión",
        "La impresora no toma las hojas",
        "Limpieza de rodillos y prueba de impresión",
    ),
    (
        "Impresión",
        "No se puede imprimir desde la red",
        "Se reinstaló el driver y la cola de impresión",
    ),
    (
        "Redes/Conectividad",
        "Sin acceso a internet en la oficina",
        "Se reconectó el patch cord en el switch",
    ),
    (
        "Redes/Conectividad",
        "WiFi lento en la sala de reuniones",
        "Se reubicó el access point",
    ),
    (
        "Cuentas/Accesos",
        "Olvidó la contraseña del correo institucional",
        "Restablecimiento de contraseña",
    ),
    (
        "Cuentas/Accesos",
        "Necesita acceso a la carpeta compartida",
        "Se otorgaron permisos de lectura",
    ),
    (
        "Software",
        "Excel se cierra al abrir archivos grandes",
        "Reparación de Office y actualización",
    ),
    ("Software", "Instalar lector de PDF", "Se instaló el software solicitado"),
    (
        "Sistemas académicos",
        "No carga el registro de notas",
        "Se limpió la caché del navegador",
    ),
    (
        "Audio/Video",
        "El proyector del auditorio no muestra imagen",
        "Se ajustó la entrada HDMI",
    ),
    ("Otros", "Mover equipos a la nueva oficina", "Traslado e instalación completados"),
]
MEDIOS = ["Presencial", "Interno", "WhatsApp", "E-ticket"]
# Lab atenciones: (tipo, descripcion, solucion)
LAB_ATENCIONES = [
    (
        "docente",
        "El docente no puede proyectar desde su laptop",
        "Se configuró la salida HDMI",
    ),
    (
        "docente",
        "Necesita instalar un programa para la clase",
        "Se instaló temporalmente el programa",
    ),
    (
        "programas",
        "AutoCAD pide activación de licencia",
        "Se reactivó la licencia de red",
    ),
    (
        "programas",
        "Visual Studio Code sin extensiones de Python",
        "Se instalaron las extensiones",
    ),
    ("correctivo", "Teclado con teclas que no responden", "Se reemplazó el teclado"),
    (
        "correctivo",
        "PC muy lenta al iniciar",
        "Se liberó espacio y se desactivaron servicios",
    ),
    (
        "preventivo",
        "Limpieza interna programada",
        "Limpieza y revisión de ventiladores",
    ),
    (
        "personal",
        "Estudiante sin acceso a su cuenta de la plataforma",
        "Se guió el cambio de contraseña",
    ),
]


def _ahora_local() -> datetime:
    return datetime.now(ZONA)


def _en(dia: date, hora: int, minuto: int = 0) -> datetime:
    return datetime.combine(dia, time(hora, minuto), ZONA)


def _x(con: Connection, sql: str, **params: object) -> object:
    return con.execute(text(sql), params)


def _uno(con: Connection, sql: str, **params: object) -> object:
    return con.execute(text(sql), params).scalar_one()


def inicio_historia(hoy: date) -> date:
    """The 1st of the month MESES_HISTORIA - 1 months before today's."""
    indice = hoy.year * 12 + hoy.month - 1 - (MESES_HISTORIA - 1)
    return date(indice // 12, indice % 12 + 1, 1)


def dias_historia(hoy: date) -> list[date]:
    """Every day Monday to Saturday from inicio_historia(hoy) to today, oldest first."""
    dias: list[date] = []
    d = inicio_historia(hoy)
    while d <= hoy:
        if d.isoweekday() <= 6:
            dias.append(d)
        d += timedelta(days=1)
    return dias


def asegurar_modulos(con: Connection, hoy: date) -> None:
    """Module calendar (PeriodosModulo) covering the history and 8 weeks ahead."""
    desde = inicio_historia(hoy)
    hasta = hoy + timedelta(weeks=8)
    ultimo = con.execute(text('select max("FechaFin") from "PeriodosModulo"')).scalar()
    primero = con.execute(
        text('select min("FechaInicio") from "PeriodosModulo"')
    ).scalar()
    inicio = (ultimo + timedelta(days=1)) if ultimo else desde
    if primero is None or primero > desde:
        inicio = desde
    n = 1
    while inicio <= hasta:
        fin = inicio + timedelta(days=27)
        cubierto = con.execute(
            text(
                'select 1 from "PeriodosModulo" where "FechaInicio" <= :f and "FechaFin" >= :i'
            ),
            {"i": inicio, "f": fin},
        ).first()
        if cubierto is None:
            _x(
                con,
                'insert into "PeriodosModulo" ("Id", "Nombre", "FechaInicio", "FechaFin") values '
                '((select coalesce(max("Id"), 0) + 1 from "PeriodosModulo"), :n, :i, :f)',
                n=f"Módulo demo {n} · {inicio:%d/%m}",
                i=inicio,
                f=fin,
            )
            n += 1
        inicio = fin + timedelta(days=1)


def _periodo(con: Connection, dia: date) -> int | None:
    return con.execute(
        text(
            'select "Id" from "PeriodosModulo" where :d between "FechaInicio" and "FechaFin" '
            'order by "FechaInicio" desc limit 1'
        ),
        {"d": dia},
    ).scalar()


def sembrar_usuarios(con: Connection, password: str) -> dict[str, tuple[int, str]]:
    """Usuarios + linked perfiles; returns email local part -> (usuario id, perfil id)."""
    hash_ = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    ahora = datetime.now(UTC)
    filas = [
        (
            clave,
            c.email,
            c.nombre,
            c.role,
            "Disponible" if c.role in ("Tecnico", "Jefe") else "Ausente",
            c.dashboard,
            TURNO_DEMO.get(clave),
            clave == "auxiliar",
        )
        for clave, c in CUENTAS_DEMO.items()
    ] + [
        (local, f"{local}@{DOMINIO_DEMO}", nombre, rol, estado, dash, turno, sabado)
        for local, nombre, rol, estado, dash, turno, sabado in EQUIPO
    ]
    roles = {
        "Jefe": "admin",
        "Tecnico": "tecnico",
        "Encargado": "encargado",
        "Auxiliar": "auxiliar",
        "Decano": "decano",
    }
    ids: dict[str, tuple[int, str]] = {}
    for clave, email, nombre, rol, estado, dash, turno, sabado in filas:
        uid = int(
            _uno(
                con,
                'insert into "Usuarios" ("Email", "PasswordHash", "DisplayName", "Role", '
                '"EstadoActual", "CanViewDashboard", "Activo", "TokenVersion", "CreatedAt", '
                '"UpdatedAt") values (:e, :h, :n, :r, :s, :d, true, 0, :a, :a) returning "Id"',
                e=email,
                h=hash_,
                n=nombre,
                r=rol,
                s=estado,
                d=dash,
                a=ahora,
            )
        )
        pid = str(
            _uno(
                con,
                "insert into horarios.perfiles (usuario_id, nombre_completo, correo, rol, "
                "activo, turno_habitual, sabado_rotativo) values (:u, :n, :e, :r, true, :t, :s) "
                "returning id",
                u=uid,
                n=nombre,
                e=email,
                r=roles[rol],
                t=turno,
                s=sabado,
            )
        )
        ids[clave] = (uid, pid)
    return ids


def sembrar_soporte(
    con: Connection, ids: dict[str, tuple[int, str]], hoy: date
) -> None:
    rng = random.Random(7)
    for gid, nombre, codigo, orden in GRUPOS_PADRES:
        _x(
            con,
            'insert into "GruposPadres" ("Id", "Nombre", "Codigo", "Orden") '
            "values (:i, :n, :c, :o) on conflict do nothing",
            i=gid,
            n=nombre,
            c=codigo,
            o=orden,
        )
    for gid, padre, nombre, codigo in GRUPOS:
        _x(
            con,
            'insert into "Grupos" ("Id", "GrupoPadreId", "Nombre", "Codigo", "Activo") '
            "values (:i, :p, :n, :c, true)",
            i=gid,
            p=padre,
            n=nombre,
            c=codigo,
        )
    for aid, padre, grupo, nombre, codigo, criticidad in AREAS:
        _x(
            con,
            'insert into "Areas" ("Id", "GrupoPadreId", "GrupoId", "Nombre", "Codigo", '
            '"Activo", "Criticidad") values (:i, :p, :g, :n, :c, true, :k)',
            i=aid,
            p=padre,
            g=grupo,
            n=nombre,
            c=codigo,
            k=criticidad,
        )
    for tabla in ("GruposPadres", "Grupos", "Areas"):
        _x(
            con,
            f"select setval(pg_get_serial_sequence('\"{tabla}\"', 'Id'), "
            f'(select max("Id") from "{tabla}"))',
        )

    tecnicos = [
        ids["tecnico"][0],
        ids["diego.arce"][0],
        ids["lucia.pinto"][0],
        ids["jefe"][0],
    ]
    # Technician shifts, Monday to Saturday, for every module around today.
    turnos = {
        ids["tecnico"][0]: ("08:00-16:00", "08:00", "16:00"),
        ids["diego.arce"][0]: (
            "07:30-12:30 / 14:30-18:30",
            "07:30",
            "12:30",
            "14:30",
            "18:30",
        ),
        ids["lucia.pinto"][0]: ("14:00-22:00", "14:00", "22:00"),
        ids["jefe"][0]: ("08:30-18:30", "08:30", "18:30"),
    }
    periodos = {
        p
        for p in (
            _periodo(con, hoy + timedelta(days=d))
            for d in range(-(hoy - inicio_historia(hoy)).days, 57, 7)
        )
        if p is not None
    }
    ahora = datetime.now(UTC)
    for periodo in sorted(periodos):
        for uid, turno in turnos.items():
            label, i1, f1, *resto = turno
            i2, f2 = [*resto, None, None][:2]
            for dia in range(1, 7):
                _x(
                    con,
                    'insert into "Horarios" ("UsuarioId", "Label", "HoraInicio1", "HoraFin1", '
                    '"HoraInicio2", "HoraFin2", "DiaSemana", "PeriodoId", "CreatedAt") '
                    "values (:u, :l, :i1, :f1, :i2, :f2, :d, :p, :a)",
                    u=uid,
                    l=label,
                    i1=i1,
                    f1=f1,
                    i2=i2,
                    f2=f2,
                    d=dia,
                    p=periodo,
                    a=ahora,
                )

    areas = {a[0]: a for a in AREAS}
    for dia in dias_historia(hoy):
        for _ in range(rng.randint(2, 6)):
            uid = rng.choice(tecnicos)
            _, padre, grupo, nombre, _, _ = areas[rng.choice(list(areas))]
            categoria, descripcion, solucion = rng.choice(TICKETS)
            creado = _en(dia, rng.randint(8, 19), rng.randint(0, 59))
            pendiente = dia >= hoy - timedelta(days=4) and rng.random() < 0.35
            _x(
                con,
                'insert into "Atenciones" ("UsuarioId", "GrupoPadreId", "GrupoId", "AreaId", '
                '"AreaSolicitante", "MedioSolicitud", "UsuarioSolicitante", "Categoria", '
                '"Descripcion", "Solucion", "Observaciones", "FueraDeTurno", "FechaRegistro", '
                '"CreatedAt", "Estado", "Prioridad", "AsignadoAId", "MotivoPendiente", '
                '"ResueltaEn", "ResueltaPorId") values (:u, :p, :g, :ar, :n, :m, :s, :c, :d, '
                ":sol, :obs, :fdt, :f, :cr, :e, :pr, :asig, :mot, :res, :resp)",
                u=uid,
                p=padre,
                g=grupo,
                ar=areas_id(areas, nombre),
                n=nombre,
                m=rng.choice(MEDIOS),
                s=rng.choice(TIPOS_SOLICITANTE),
                c=categoria,
                obs=f"Solicitó: {rng.choice(SOLICITANTES)}",
                d=descripcion,
                sol=None if pendiente else solucion,
                fdt=creado.hour >= 19,
                f=dia,
                cr=creado,
                e="pendiente" if pendiente else "resuelta",
                pr=rng.randint(1, 3) if pendiente else None,
                asig=uid if pendiente else None,
                mot=rng.choice(["repuesto", "garantia", "visita", "otro"])
                if pendiente
                else None,
                res=None
                if pendiente
                else creado + timedelta(minutes=rng.randint(10, 180)),
                resp=None if pendiente else uid,
            )

    for uid, texto, estado in [
        (
            ids["auxiliar"][0],
            "Sería útil poder adjuntar fotos a las atenciones de laboratorio.",
            "Pendiente",
        ),
        (
            ids["tecnico"][0],
            "Agregar un filtro por prioridad en los pendientes.",
            "Revisada",
        ),
        (
            ids["encargado"][0],
            "Un recordatorio del cierre de turno cinco minutos antes.",
            "Pendiente",
        ),
    ]:
        _x(
            con,
            'insert into "Sugerencias" ("UsuarioId", "Texto", "Estado", "CreatedAt") '
            "values (:u, :t, :e, :a)",
            u=uid,
            t=texto,
            e=estado,
            a=ahora - timedelta(days=rng.randint(1, 12)),
        )


def areas_id(
    areas: dict[int, tuple[int, int, int | None, str, str, int]], nombre: str
) -> int:
    return next(a for a, fila in areas.items() if fila[3] == nombre)


def sembrar_asignaciones(con: Connection, hoy: date, jefe: str) -> int:
    """Semester lab classes and a few events; returns how many classes were created."""
    pares = con.execute(
        text(
            "select dm.docente_id, dm.materia_id, min(dc.carrera_id) "
            "from horarios.docente_materias dm "
            "join horarios.materias m on m.id = dm.materia_id and m.activo "
            "join horarios.docentes d on d.id = dm.docente_id and d.activo "
            "join horarios.docente_carreras dc on dc.docente_id = dm.docente_id "
            "group by dm.docente_id, dm.materia_id order by dm.docente_id, dm.materia_id"
        )
    ).all()
    ambientes = [
        int(a)
        for a in con.execute(
            text(
                "select id from horarios.ambientes where estado = 'activo' order by orden, id"
            )
        ).scalars()
    ]
    bloques = con.execute(
        text(
            "select hora_inicio, hora_fin from horarios.bloques_horario order by orden"
        )
    ).all()
    if not pares or not ambientes:
        return 0
    rng = random.Random(11)
    elegidos = rng.sample(pares, min(len(pares), 28))
    # Each class takes two weekly slots; a slot = (ambiente, day, block) is used once.
    libres = [
        (a, d, b) for a in ambientes for d in range(1, 7) for b in range(len(bloques))
    ]
    rng.shuffle(libres)
    inicio = hoy - timedelta(weeks=SEMANAS)
    fin = hoy + timedelta(weeks=14)
    creadas = 0
    ocupado: set[tuple[int, int, int]] = set()
    for n, (docente, materia, carrera) in enumerate(elegidos):
        if len(libres) < 2:
            break
        aid = _uno(
            con,
            "insert into horarios.asignaciones (sistema_id, docente_id, materia_id, carrera_id, "
            "grupo, fecha_inicio, fecha_fin, creado_por) values ((select id from "
            "horarios.sistemas_academicos where codigo = 'SEMESTRAL'), :d, :m, :c, :g, :i, :f, "
            ":p) returning id",
            d=docente,
            m=materia,
            c=carrera,
            g=f"G{1 + n % 3}",
            i=inicio,
            f=fin,
            p=jefe,
        )
        for _ in range(2):
            # A docente teaches one class at a time: skip slots that clash with theirs.
            slot = next(
                (x for x in reversed(libres) if (docente, x[1], x[2]) not in ocupado),
                None,
            )
            if slot is None:
                break
            libres.remove(slot)
            ambiente, dia, bloque = slot
            ocupado.add((docente, dia, bloque))
            hora_inicio, hora_fin = bloques[bloque]
            _x(
                con,
                "insert into horarios.asignacion_horarios (asignacion_id, dia_semana, "
                "hora_inicio, hora_fin, ambiente_id) values (:a, :d, :i, :f, :amb)",
                a=aid,
                d=dia,
                i=hora_inicio,
                f=hora_fin,
                amb=ambiente,
            )
        creadas += 1

    # Events and thesis defenses in the coming days, on slots no class uses.
    eventos = [
        ("EVENTO", "Feria de proyectos de Ingeniería", "taller", 2),
        ("DEFENSA", "Defensa de grado: sistema de inventario", None, 4),
        ("MANTENIMIENTO", "Mantenimiento de imágenes de disco", None, 6),
    ]
    for tipo, titulo, categoria, en_dias in eventos:
        if not libres:
            break
        ambiente, dia_semana, bloque = libres.pop()
        hora_inicio, hora_fin = bloques[bloque]
        dia = hoy + timedelta(days=en_dias)
        while dia.isoweekday() != dia_semana:
            dia += timedelta(days=1)
        rid = _uno(
            con,
            "insert into horarios.reservas (tipo_id, titulo, responsable, categoria, creado_por) "
            "values ((select id from horarios.tipos_reserva where codigo = :t), :ti, :r, :c, :p) "
            "returning id",
            t=tipo,
            ti=titulo,
            r="Jefatura de Sistemas",
            c=categoria,
            p=jefe,
        )
        _x(
            con,
            "insert into horarios.reserva_horarios (reserva_id, ambiente_id, fecha, hora_inicio, "
            "hora_fin) values (:r, :a, :f, :i, :h)",
            r=rid,
            a=ambiente,
            f=dia,
            i=hora_inicio,
            h=hora_fin,
        )
    return creadas


def sembrar_turnos(con: Connection, ids: dict[str, tuple[int, str]], hoy: date) -> None:
    """Auxiliar shifts, opened/closed lab days, closing reports and lab atenciones."""
    rng = random.Random(23)
    equipo = {
        "auxiliar": "M",
        "paola.suarez": "MD",
        "joel.cuellar": "T",
        "encargado": "M",
        "andres.vargas": "T",
        "rocio.aguilera": "N",
    }
    desde = inicio_historia(hoy) - timedelta(weeks=1)
    for clave, turno in equipo.items():
        _x(
            con,
            "insert into horarios.turnos_programados (perfil_id, turno, desde, creado_por) "
            "values (:p, :t, :d, :c)",
            p=ids[clave][1],
            t=turno,
            d=desde,
            c=ids["jefe"][1],
        )
    por_turno: dict[str, list[str]] = {}
    for clave, turno in equipo.items():
        por_turno.setdefault(turno, []).append(ids[clave][1])
    horas = {"M": (7, 12), "MD": (12, 16), "T": (14, 18), "N": (18, 22)}
    pcs = con.execute(
        text(
            "select id, ambiente_id from horarios.ambiente_pcs "
            "where estado = 'operativa' order by id"
        )
    ).all()
    docentes = [
        int(d)
        for d in con.execute(
            text("select id from horarios.docentes order by id")
        ).scalars()
    ]

    hora_actual = _ahora_local().hour
    for dia in dias_historia(hoy):
        abierto = False
        for turno, perfiles in por_turno.items():
            h_ini, h_fin = horas[turno]
            # Today: shifts already over are closed, the first running one stays open
            # (only one shift may be open at a time) and later ones do not exist yet.
            pasado = dia < hoy or h_fin <= hora_actual
            if not pasado and (abierto or h_ini > hora_actual):
                continue
            abierto = abierto or not pasado
            if not pasado:
                h_fin = hora_actual + 1
            abre = perfiles[0]
            tid = _uno(
                con,
                "insert into horarios.turnos_trabajo (fecha, turno, estado, auxiliar_apertura_id, "
                "abierto_en, auxiliar_cierre_id, cerrado_en, notas_cierre) values (:f, :t, :e, "
                ":a, :ab, :c, :ce, :n) returning id",
                f=dia,
                t=turno,
                e="cerrado" if pasado else "abierto",
                a=abre,
                ab=_en(dia, h_ini, rng.randint(0, 15)),
                c=abre if pasado else None,
                ce=_en(dia, h_fin - 1, rng.randint(40, 59)) if pasado else None,
                n="Sin novedades" if pasado else None,
            )
            for _ in range(rng.randint(1, 4)):
                tipo, descripcion, solucion = rng.choice(LAB_ATENCIONES)
                pc_id, ambiente_id = rng.choice(pcs)
                creado = min(
                    _en(dia, rng.randint(h_ini, h_fin - 1), rng.randint(0, 59)),
                    _ahora_local() - timedelta(minutes=5),
                )
                resuelta = pasado or rng.random() < 0.6
                auxiliar = rng.choice(perfiles)
                _x(
                    con,
                    "insert into horarios.atenciones (turno_trabajo_id, ambiente_id, pc_id, "
                    "docente_id, tipo, descripcion, prioridad, estado, auxiliar_id, creado_en, "
                    "resuelto_por, resuelto_en, alcance, solucion, turno, medio_solicitud, "
                    "urgente) values (:t, :a, :pc, :d, :ti, :de, :pr, :e, :aux, :cr, :rp, :re, "
                    "'individual', :s, :tu, :m, false)",
                    t=tid,
                    a=ambiente_id,
                    pc=pc_id if tipo in ("correctivo", "preventivo") else None,
                    d=rng.choice(docentes) if tipo == "docente" and docentes else None,
                    ti=tipo,
                    de=descripcion,
                    pr=rng.randint(1, 3),
                    e="resuelto" if resuelta else "pendiente",
                    aux=auxiliar,
                    cr=creado,
                    rp=auxiliar if resuelta else None,
                    re=creado + timedelta(minutes=rng.randint(5, 60))
                    if resuelta
                    else None,
                    s=solucion if resuelta else None,
                    tu=turno,
                    m=rng.choice(["Presencial", "WhatsApp"]),
                )
            if pasado:
                validado = dia < hoy - timedelta(days=2)
                _x(
                    con,
                    "insert into horarios.reportes_turno (fecha, turno, auxiliar_id, novedades, "
                    "creado_en, estado, validado_por, validado_en) values (:f, :t, :a, :n, :c, "
                    ":e, :vp, :ve)",
                    f=dia,
                    t=turno,
                    a=abre,
                    n=rng.choice(
                        [
                            "Turno sin novedades.",
                            "Se reportó un proyector con imagen tenue en el LAB-03.",
                            "Dos PCs reiniciadas por actualización de Windows.",
                            "Se prestó un cable HDMI al docente de Redes.",
                        ]
                    ),
                    c=_en(dia, h_fin - 1, rng.randint(30, 59)),
                    e="validado" if validado else "pendiente",
                    vp=ids["encargado"][1] if validado else None,
                    ve=_en(dia + timedelta(days=1), 9) if validado else None,
                )


def sembrar_operacion(
    con: Connection, ids: dict[str, tuple[int, str]], hoy: date
) -> None:
    """Substitutions, loans, lost items, assets, supplies, renewals, maintenance, notices."""
    aux, paola, joel = (
        ids["auxiliar"][1],
        ids["paola.suarez"][1],
        ids["joel.cuellar"][1],
    )
    encargado, jefe = ids["encargado"][1], ids["jefe"][1]
    ambientes = [
        int(a)
        for a in con.execute(
            text("select id from horarios.ambientes order by id")
        ).scalars()
    ]
    manana = hoy + timedelta(days=1)
    while manana.isoweekday() == 7:
        manana += timedelta(days=1)
    suplencias = [
        (manana, "M", aux, paola, "Cita médica por la mañana", "pendiente"),
        (
            hoy
            + timedelta(days=3 if (hoy + timedelta(days=3)).isoweekday() != 7 else 4),
            "T",
            joel,
            aux,
            "Examen en la universidad",
            "aprobada",
        ),
    ]
    for fecha, turno, titular, suplente, motivo, estado in suplencias:
        _x(
            con,
            "insert into horarios.suplencias (fecha, turno, titular_id, suplente_id, motivo, "
            "estado, solicitada_por, resuelta_por) values (:f, :t, :ti, :s, :m, :e, :sp, :rp)",
            f=fecha,
            t=turno,
            ti=titular,
            s=suplente,
            m=motivo,
            e=estado,
            sp=titular,
            rp=encargado if estado != "pendiente" else None,
        )

    ahora = _ahora_local()
    for item, detalle, solicitante, horas, devuelto in [
        ("hdmi", None, "Ing. Salvatierra", 1, False),
        ("control_proyector", None, "Lic. Romero", 2, False),
        ("adaptador", "USB-C a HDMI", "Dra. Méndez", 26, True),
        ("extension", None, "Lic. Chávez", 50, True),
    ]:
        prestado = ahora - timedelta(hours=horas)
        _x(
            con,
            "insert into horarios.prestamos (ambiente_id, turno, entregado_por, solicitante, item, "
            "detalle, estado, prestado_en, devuelto_en, recibido_por) values (:a, 'M', :e, :s, "
            ":i, :d, :st, :p, :de, :r)",
            a=ambientes[horas % len(ambientes)],
            e=aux,
            s=solicitante,
            i=item,
            d=detalle,
            st="devuelto" if devuelto else "prestado",
            p=prestado,
            de=prestado + timedelta(hours=2) if devuelto else None,
            r=aux if devuelto else None,
        )

    for nombre, descripcion, dias, _ in OBJETOS:
        _x(
            con,
            "insert into horarios.objetos_perdidos (nombre, descripcion, ambiente_id, "
            "encontrado_en, encontrado_por, foto_path) values (:n, :d, :a, :e, :p, :f)",
            n=nombre,
            d=descripcion,
            a=ambientes[dias % len(ambientes)],
            e=ahora - timedelta(days=dias),
            p=aux,
            f=f"demo/objeto-{dias}.webp",
        )

    activos = [
        ("ADM-PC-001", "pc", "Dell", "OptiPlex 7090", 1, "Contabilidad", "operativo"),
        ("ADM-PC-002", "pc", "HP", "ProDesk 400 G7", 2, "Caja", "operativo"),
        (
            "ADM-PC-003",
            "pc",
            "Lenovo",
            "ThinkCentre M70q",
            3,
            "Registro",
            "mantenimiento",
        ),
        (
            "ADM-LAP-001",
            "laptop",
            "Lenovo",
            "ThinkPad E14",
            6,
            "Rectorado",
            "operativo",
        ),
        (
            "ADM-IMP-001",
            "impresora",
            "Epson",
            "EcoTank L6270",
            3,
            "Registro",
            "operativo",
        ),
        (
            "ADM-IMP-002",
            "multifuncional",
            "Brother",
            "MFC-L2750DW",
            1,
            "Contabilidad",
            "operativo",
        ),
        (
            "AUD-PRY-001",
            "proyector",
            "Epson",
            "PowerLite X49",
            9,
            "Derecho",
            "operativo",
        ),
        ("RED-SW-001", "red", "TP-Link", "TL-SG1024", 5, "Biblioteca", "operativo"),
        ("ADM-UPS-001", "ups", "APC", "Back-UPS 1500", 2, "Caja", "en_deposito"),
        ("ADM-MON-001", "monitor", "Samsung", "S24R350", 4, "Bienestar", "baja"),
    ]
    activo_ids: list[int] = []
    for codigo, tipo, marca, modelo, area, ubicacion, estado in activos:
        activo_ids.append(
            int(
                _uno(
                    con,
                    "insert into horarios.activos (codigo_activo, tipo, marca, modelo, area_id, "
                    "ubicacion, estado, fecha_compra, garantia_hasta) values (:c, :t, :ma, :mo, "
                    ":a, :u, :e, :fc, :g) returning id",
                    c=codigo,
                    t=tipo,
                    ma=marca,
                    mo=modelo,
                    a=area,
                    u=ubicacion,
                    e=estado,
                    fc=hoy - timedelta(days=500),
                    g=hoy + timedelta(days=230),
                )
            )
        )

    for codigo, nombre, tipo, unidad, minimo, entrada in [
        ("TON-85A", "Tóner HP 85A", "toner", "unidad", 2, 5),
        ("CAB-HDMI-2M", "Cable HDMI 2 m", "cable", "unidad", 4, 3),
        ("CAB-UTP-6", "Cable UTP Cat 6", "cable", "metro", 50, 120),
        ("TEC-USB", "Teclado USB", "periferico", "unidad", 3, 8),
        ("MOU-USB", "Mouse USB", "periferico", "unidad", 5, 4),
    ]:
        iid = _uno(
            con,
            "insert into horarios.insumos (codigo, nombre, tipo, unidad, stock_minimo, activo) "
            "values (:c, :n, :t, :u, :m, true) returning id",
            c=codigo,
            n=nombre,
            t=tipo,
            u=unidad,
            m=minimo,
        )
        _x(
            con,
            "insert into horarios.insumos_movimientos (insumo_id, tipo_movimiento, cantidad, "
            "referencia) values (:i, 'entrada', :c, 'Compra inicial (demo)')",
            i=iid,
            c=entrada,
        )

    for tipo, nombre, proveedor, dias, costo in [
        ("licencia", "Microsoft 365 Educación", "Microsoft", 12, 0),
        ("licencia", "Antivirus para laboratorios", "ESET", 40, 2800),
        ("dominio", "Dominio del sitio institucional", "NIC Bolivia", 95, 350),
        ("certificado", "Certificado SSL del campus virtual", "Let's Encrypt", 5, 0),
        ("contrato", "Mantenimiento de fotocopiadoras", "Servicopias SRL", 150, 6400),
    ]:
        _x(
            con,
            "insert into horarios.vencimientos (tipo, nombre, proveedor, fecha_vencimiento, costo, "
            "moneda, creado_por) values (:t, :n, :p, :f, :c, 'BOB', :u)",
            t=tipo,
            n=nombre,
            p=proveedor,
            f=hoy + timedelta(days=dias),
            c=costo,
            u=jefe,
        )

    for objetivo, ambiente, activo, titulo, dias, ultimo in [
        (
            "laboratorio",
            ambientes[0],
            None,
            "Limpieza de equipos del laboratorio",
            30,
            34,
        ),
        ("laboratorio", ambientes[1], None, "Revisión de proyector y audio", 60, 20),
        (
            "activo",
            None,
            activo_ids[4],
            "Limpieza de cabezales de la impresora",
            45,
            10,
        ),
    ]:
        _x(
            con,
            "insert into horarios.mantenimiento_planes (objetivo, ambiente_id, activo_id, titulo, "
            "frecuencia_dias, activo, ultimo_en) values (:o, :a, :ac, :t, :f, true, :u)",
            o=objetivo,
            a=ambiente,
            ac=activo,
            t=titulo,
            f=dias,
            u=ahora - timedelta(days=ultimo),
        )

    for destinatario, tipo, titulo, enlace in [
        (
            jefe,
            "vencimiento",
            "El certificado SSL del campus virtual vence en 5 días",
            "/vencimientos",
        ),
        (encargado, "cierre_pendiente", "Hay cierres de turno por validar", "/cierres"),
        (aux, "suplencia_solicitada", "Pediste una suplencia para mañana", "/mi-turno"),
    ]:
        _x(
            con,
            "insert into horarios.avisos (destinatario_id, tipo, titulo, enlace) "
            "values (:d, :t, :ti, :e)",
            d=destinatario,
            t=tipo,
            ti=titulo,
            e=enlace,
        )


OBJETOS = [
    ("Chamarra azul", "Talla M, con capucha", 1, (37, 99, 235)),
    ("Calculadora científica", "Casio, con nombre borrado", 3, (100, 116, 139)),
    ("Memoria USB 32 GB", "Color negro", 6, (30, 41, 59)),
]


def escribir_fotos() -> None:
    """Placeholder photos of the seeded lost items (the disk of a free host is wiped on
    every restart, so this runs on every start, even when the data is already there)."""
    from PIL import Image, ImageDraw

    base = Path(
        os.environ.get("ASIGNACION_DATA_DIR")
        or Path(__file__).resolve().parents[1] / "data" / "asignacion"
    )
    carpeta = base / "objetos-perdidos" / "demo"
    carpeta.mkdir(parents=True, exist_ok=True)
    for nombre, _, dias, color in OBJETOS:
        imagen = Image.new("RGB", (480, 360), color)
        ImageDraw.Draw(imagen).text(
            (24, 160), f"{nombre} (foto de ejemplo)", fill=(255, 255, 255)
        )
        imagen.save(carpeta / f"objeto-{dias}.webp", "WEBP", quality=70)


def ya_sembrada(con: Connection) -> bool:
    return (
        con.execute(
            text('select 1 from "Usuarios" where lower("Email") = :e'),
            {"e": EMAIL_MARCADOR},
        ).first()
        is not None
    )


def sembrar(con: Connection, password: str) -> dict[str, int]:
    hoy = _ahora_local().date()
    asegurar_modulos(con, hoy)
    ids = sembrar_usuarios(con, password)
    # Triggers that check "who is acting" (fn_usuario_actual) see the demo Jefe.
    _x(con, "select set_config('app.usuario_id', :u, true)", u=str(ids["jefe"][0]))
    sembrar_soporte(con, ids, hoy)
    clases = sembrar_asignaciones(con, hoy, ids["jefe"][1])
    sembrar_turnos(con, ids, hoy)
    sembrar_operacion(con, ids, hoy)
    return {"usuarios": len(ids), "clases": clases}


def conteos(con: Connection) -> dict[str, int]:
    tablas = [
        '"Usuarios"',
        "horarios.perfiles",
        '"Areas"',
        '"Atenciones"',
        '"Horarios"',
        '"Sugerencias"',
        "horarios.asignaciones",
        "horarios.asignacion_horarios",
        "horarios.reservas",
        "horarios.turnos_trabajo",
        "horarios.reportes_turno",
        "horarios.atenciones",
        "horarios.suplencias",
        "horarios.prestamos",
        "horarios.objetos_perdidos",
        "horarios.activos",
        "horarios.insumos",
        "horarios.vencimientos",
        "horarios.mantenimiento_planes",
        "horarios.avisos",
    ]
    return {t: int(_uno(con, f"select count(*) from {t}")) for t in tablas}


def main() -> None:
    exigir_modo_demo("seed_demo")
    url = os.environ.get("DATABASE_URL", "")
    if not url:
        sys.exit("seed_demo: set DATABASE_URL")
    password = os.environ.get("DEMO_PASSWORD") or PASSWORD_DEMO
    escribir_fotos()
    with create_engine(url).begin() as con:
        if ya_sembrada(con):
            print("seed_demo: demo data already present, nothing to do")
            return
        if con.execute(text('select count(*) from "Usuarios"')).scalar_one():
            sys.exit(
                "seed_demo: refusing: this database has users but is not a demo database"
            )
        sembrar(con, password)
        for tabla, n in conteos(con).items():
            print(f"  {tabla}: {n}")
    print("seed_demo: done")


if __name__ == "__main__":
    main()
