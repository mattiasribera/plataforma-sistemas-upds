"""Data `horarios`: real facultades, docentes and materias (2026).

Ported from franconex/ASIGNACION_DE-HORARIOS@f6f0223 (script
36_datos_reales_catalogos.sql, from "ASIGNACIONES DE LABORATORIOS - ENERO
2026.xlsx"), the official catalogs. The upstream script only inserts into empty
tables; this migration reconciles instead, and is idempotent:

- A real row matches existing rows by normalized text (case, accents and extra
  spaces ignored): carreras by sigla or nombre, docentes by nombres +
  apellidos, materias by nombre. The oldest match is kept and takes the real
  values (nombre, sigla, color, activo); other matches are duplicates: their
  references (asignaciones, cesiones, reservas, atenciones, docente links)
  move to the kept row and the duplicate is deleted. Unmatched real rows are
  inserted.
- Rows that match no real row are test data: deleted when nothing references
  them (links in docente_carreras / docente_materias do not count), otherwise
  kept and reported.
- The real docente-facultad and docente-materia links are added (existing
  links are kept: asignaciones keep adding them).

Downgrade leaves the data as is (removed test rows cannot be restored).

Revision ID: 0032_horarios_catalogos_reales
Revises: 0031_horarios_pcs_reales
Create Date: 2026-10-11
"""

import logging
from collections.abc import Sequence

from sqlalchemy import text
from sqlalchemy.engine import Connection

from alembic import op

revision: str = "0032_horarios_catalogos_reales"
down_revision: str | None = "0031_horarios_pcs_reales"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

log = logging.getLogger("alembic.runtime.migration")


def _norm(expr: str) -> str:
    """SQL: text without case, accents or repeated spaces."""
    return (
        f"translate(lower(btrim(regexp_replace({expr}, '\\s+', ' ', 'g'))),"
        " 'áéíóúüñ', 'aeiouun')"
    )


# Every column that points at each catalog (link tables handled apart).
_REFERENCIAS = {
    "carreras": [
        ("asignaciones", "carrera_id"),
        ("cesiones", "carrera_receptor_id"),
        ("reservas", "carrera_id"),
    ],
    "docentes": [
        ("asignaciones", "docente_id"),
        ("cesiones", "docente_receptor_id"),
        ("atenciones", "docente_id"),
    ],
    "materias": [("asignaciones", "materia_id")],
}
# Link tables: (table, column pointing at the catalog, the other key column)
_ENLACES = {
    "carreras": [("docente_carreras", "carrera_id", "docente_id")],
    "docentes": [
        ("docente_carreras", "docente_id", "carrera_id"),
        ("docente_materias", "docente_id", "materia_id"),
    ],
    "materias": [("docente_materias", "materia_id", "docente_id")],
}

# Match of an existing row `c` against a real row `r` (temp table `_real`).
_COINCIDE = {
    "carreras": f"upper(btrim(c.sigla)) = upper(r.sigla)"
    f" or {_norm('c.nombre')} = {_norm('r.nombre')}",
    "docentes": f"{_norm('c.nombres')} = {_norm('r.nombres')}"
    f" and {_norm('c.apellidos')} = {_norm('r.apellidos')}",
    "materias": f"{_norm('c.nombre')} = {_norm('r.nombre')}",
}
_COLUMNAS = {
    "carreras": ["nombre", "sigla", "color"],
    "docentes": ["nombres", "apellidos"],
    "materias": ["nombre"],
}


def _referenciado(tabla: str, alias: str) -> str:
    return " or ".join(
        f"exists (select 1 from horarios.{t} x where x.{col} = {alias}.id)"
        for t, col in _REFERENCIAS[tabla]
    )


def _reconciliar_tabla(c: Connection, tabla: str, filas: list[tuple]) -> dict:
    cols = _COLUMNAS[tabla]
    c.execute(text("drop table if exists _real"))
    c.execute(
        text(
            "create temp table _real (n int primary key, "
            + ", ".join(f"{x} text not null" for x in cols)
            + ")"
        )
    )
    c.execute(
        text(f"insert into _real values (:n, {', '.join(':' + x for x in cols)})"),
        [
            {"n": i, **dict(zip(cols, fila, strict=True))}
            for i, fila in enumerate(filas)
        ],
    )
    # Each existing row joins its first matching real row; per real row the
    # oldest match is kept (`canon`), the rest are duplicates.
    c.execute(text("drop table if exists _map"))
    c.execute(
        text(
            f"""
            create temp table _map as
            select distinct on (c.id) c.id, r.n
              from horarios.{tabla} c join _real r on {_COINCIDE[tabla]}
             order by c.id, r.n
            """
        )
    )
    c.execute(
        text(
            """
            alter table _map add column canon bigint;
            update _map m set canon = k.id
              from (select n, min(id) id from _map group by n) k where k.n = m.n;
            """
        )
    )
    reasignadas = 0
    for t, col in _REFERENCIAS[tabla]:
        reasignadas += c.execute(
            text(
                f"update horarios.{t} x set {col} = m.canon"
                f" from _map m where x.{col} = m.id and m.id <> m.canon"
            )
        ).rowcount
    for t, col, otra in _ENLACES[tabla]:
        c.execute(
            text(
                f"insert into horarios.{t} ({col}, {otra})"
                f" select m.canon, x.{otra} from horarios.{t} x"
                f" join _map m on x.{col} = m.id and m.id <> m.canon"
                " on conflict do nothing"
            )
        )
    duplicados = c.execute(
        text(
            f"delete from horarios.{tabla} c using _map m"
            " where c.id = m.id and m.id <> m.canon"
        )
    ).rowcount
    sets = ", ".join(f"{x} = r.{x}" for x in cols)
    distinto = " or ".join(f"c.{x} is distinct from r.{x}" for x in cols)
    actualizadas = c.execute(
        text(
            f"update horarios.{tabla} c set {sets}, activo = true"
            " from _map m join _real r on r.n = m.n"
            f" where c.id = m.canon and ({distinto} or not c.activo)"
        )
    ).rowcount
    nuevas = c.execute(
        text(
            f"insert into horarios.{tabla} ({', '.join(cols)})"
            f" select {', '.join('r.' + x for x in cols)} from _real r"
            " where not exists (select 1 from _map m where m.n = r.n)"
            " order by r.n"
        )
    ).rowcount
    # Not a real row: test data.
    sobrantes = f"""
        from horarios.{tabla} c
       where not exists (select 1 from _real r where {_COINCIDE[tabla]})
    """
    borradas = c.execute(
        text(
            f"delete from horarios.{tabla} c where c.id in"
            f" (select c.id {sobrantes} and not ({_referenciado(tabla, 'c')}))"
        )
    ).rowcount
    conservadas = [
        r[0]
        for r in c.execute(
            text(
                f"select concat_ws(' ', {', '.join('c.' + x for x in cols)})"
                f" {sobrantes} order by c.id"
            )
        )
    ]
    return {
        "nuevas": nuevas,
        "actualizadas": actualizadas,
        "duplicados": duplicados,
        "reasignadas": reasignadas,
        "borradas": borradas,
        "conservadas": conservadas,
    }


def _enlazar(c: Connection) -> dict:
    c.execute(text("drop table if exists _enlace"))
    c.execute(
        text("create temp table _enlace (nombres text, apellidos text, valor text)")
    )
    docente = (
        f"{_norm('d.nombres')} = {_norm('e.nombres')}"
        f" and {_norm('d.apellidos')} = {_norm('e.apellidos')}"
    )
    resultado = {}
    for tabla, filas, join in (
        (
            "docente_carreras",
            DOCENTE_CARRERAS,
            "join horarios.carreras o on upper(o.sigla) = upper(e.valor)",
        ),
        (
            "docente_materias",
            DOCENTE_MATERIAS,
            f"join horarios.materias o on {_norm('o.nombre')} = {_norm('e.valor')}",
        ),
    ):
        otra = "carrera_id" if tabla == "docente_carreras" else "materia_id"
        c.execute(text("truncate _enlace"))
        c.execute(
            text("insert into _enlace values (:nombres, :apellidos, :valor)"),
            [{"nombres": a, "apellidos": b, "valor": v} for a, b, v in filas],
        )
        resultado[tabla] = c.execute(
            text(
                f"insert into horarios.{tabla} (docente_id, {otra})"
                f" select distinct d.id, o.id from _enlace e"
                f" join horarios.docentes d on {docente} {join}"
                " on conflict do nothing"
            )
        ).rowcount
    return resultado


def reconciliar(c: Connection) -> dict:
    """Bring the catalogs to the real data; returns what changed."""
    informe = {
        "carreras": _reconciliar_tabla(c, "carreras", CARRERAS),
        "docentes": _reconciliar_tabla(c, "docentes", DOCENTES),
        "materias": _reconciliar_tabla(c, "materias", [(m,) for m in MATERIAS]),
        "enlaces": _enlazar(c),
    }
    for tabla in ("_real", "_map", "_enlace"):
        c.execute(text(f"drop table if exists {tabla}"))
    return informe


def upgrade() -> None:
    informe = reconciliar(op.get_bind())
    for clave, valor in informe.items():
        log.info("catalogos reales %s: %s", clave, valor)


def downgrade() -> None:
    # Data reconciliation: removed test rows cannot be restored.
    pass


# --- data (script 36) --------------------------------------------------------------

# (nombre, sigla, color)
CARRERAS = [
    ("Ingeniería de Sistemas", "SIS", "#2563eb"),
    ("Ingeniería en Redes y Telecomunicaciones", "RED", "#0891b2"),
    ("Ingeniería Industrial", "IND", "#ea580c"),
    ("Ingeniería Comercial", "COM", "#16a34a"),
    ("Medicina", "MED", "#dc2626"),
    ("Administración de Empresas", "ADM", "#7c3aed"),
    ("Contaduría Pública", "CON", "#0d9488"),
    ("Marketing y Publicidad", "MKT", "#db2777"),
    ("Ciencias de la Comunicación Social", "CCS", "#ca8a04"),
    ("Psicología", "PSI", "#9333ea"),
    ("Derecho", "DER", "#475569"),
]

# (nombres, apellidos)
DOCENTES = [
    ("Edgar", "Aguilera"),
    ("Erick", "Alcázar"),
    ("Rosa", "Alpire"),
    ("Julián", "Añez"),
    ("Silvia", "Arce"),
    ("Lucía", "Ávila"),
    ("Tomás", "Ávila"),
    ("Adrián", "Balcázar"),
    ("Raúl", "Bazán"),
    ("Noemí", "Burgos"),
    ("Sonia", "Bustillos"),
    ("Rocío", "Calvimontes Zurita"),
    ("Lucía", "Camacho"),
    ("José Luis", "Cardozo"),
    ("Alejandra", "Carrasco"),
    ("Ángela", "Chávez"),
    ("Ricardo", "Claros"),
    ("Rodolfo", "Coca"),
    ("Ignacio", "Daza"),
    ("Alicia", "Durán"),
    ("Manuel", "Egüez"),
    ("Rodolfo", "Espinoza"),
    ("Alicia", "Fernández"),
    ("Juana", "Ferrufino"),
    ("Julián", "Ferrufino"),
    ("Olga", "Galarza"),
    ("Marcela", "Gamarra"),
    ("Ramiro", "Gareca"),
    ("Samuel", "Herbas"),
    ("Bruno", "Ibáñez"),
    ("Mónica", "Iriarte"),
    ("Tatiana", "Landa"),
    ("Patricia", "Leaños"),
    ("Valeria", "Leaños"),
    ("Julián", "Lijerón"),
    ("Martín", "Loayza"),
    ("Jhonny", "Medina"),
    ("Camila", "Mejía"),
    ("Gregorio", "Mercado"),
    ("Kevin", "Nava"),
    ("Lorena", "Núñez"),
    ("Eduardo", "Ojopi"),
    ("Óscar", "Ojopi"),
    ("Cecilia", "Oporto"),
    ("Helen", "Oporto"),
    ("Claudia", "Paniagua"),
    ("Nelson", "Peredo"),
    ("Gladys", "Pinto"),
    ("Octavio", "Ramallo"),
    ("Ingrid", "Roca"),
    ("Dayana", "Rojas"),
    ("Elena", "Rueda"),
    ("Fabiola", "Sandoval"),
    ("Gregorio", "Sanjinés"),
    ("Cristina", "Sejas"),
    ("Fernando", "Terrazas"),
    ("Carlos", "Toledo"),
    ("Leonardo", "Toledo"),
    ("Dayana", "Ugarte"),
    ("Armando", "Vásquez"),
    ("Felipe", "Velasco"),
    ("Manuel", "Velasco"),
    ("Juan Carlos", "Villarroel"),
    ("Karen", "Yucra"),
    ("Jorge", "Zabala"),
    ("Gonzalo", "Zeballos"),
]

MATERIAS = [
    "Administración de Base de Datos I",
    "Antenas y Propagación",
    "Análisis de Sistemas y Señales",
    "Aplicaciones Móviles",
    "Auditoría de Sistemas",
    "Base de Datos I",
    "Base de Datos II",
    "Campos Electromagnéticos",
    "Circuitos Eléctricos II",
    "Comunicaciones Digitales I",
    "Cálculo I",
    "Deontología",
    "Derecho Administrativo y Regulatorio",
    "Derecho de Hidrocarburos",
    "Desarrollo de Sistemas I",
    "Desarrollo de Sistemas II",
    "Dibujo Computarizado",
    "Diseño Gráfico",
    "Diseño Web I",
    "Diseño Web II",
    "Electrónica II",
    "Estadística Descriptiva",
    "Estadística Inferencial",
    "Estructura de Datos",
    "Estructuras Discretas",
    "Fundamentos de Sistemas de Comunicación",
    "Hardware, Software y Redes",
    "Herramientas Digitales",
    "Informática Educativa",
    "Ingeniería de Software I",
    "Ingeniería de Software II",
    "Inglés Técnico I",
    "Inglés Técnico II",
    "Instalación y Certificación de Redes",
    "Inteligencia Artificial",
    "Inteligencia de Negocios",
    "Investigación Operativa I",
    "Investigación de Mercado I",
    "Medicina (laboratorio)",
    "Medios de Transmisión",
    "Modalidad de Grado - Examen de Grado Redes",
    "Modalidad de Grado - Examen de Grado Sistemas",
    "Modalidad de Grado - Proyectos",
    "Planificación de Marketing",
    "Programación Básica",
    "Programación I",
    "Programación II",
    "Programación III",
    "Programación IV",
    "Programación Numérica",
    "Programación Web I",
    "Programación Web II",
    "Programación de Aplicaciones",
    "Redes I",
    "Redes II",
    "Redes III",
    "Redes IV",
    "Redes Inalámbricas y Móviles",
    "Robótica",
    "Seguridad Informática",
    "Seguridad en Redes",
    "Sistemas Digitales I",
    "Sistemas Digitales II",
    "Sistemas Multimedia",
    "Sistemas Operativos I",
    "Sistemas Operativos II",
    "Sistemas de Comunicación Óptica",
    "Sistemas de Información I",
    "Sistemas de Información II",
    "Sistemas de Información III",
    "Sistemas de Radiocomunicación I",
    "Sistemas de Radiocomunicación II",
    "Taller de Redes",
    "Taller de Sistemas Operativos I",
    "Taller de Sistemas Operativos II",
    "Tecnología Web I",
    "Tecnología Web II",
    "Tecnología de Base de Datos I",
    "Tecnologías Inalámbricas",
    "Trading",
]

# (nombres, apellidos, sigla de la facultad)
DOCENTE_CARRERAS = [
    ("Edgar", "Aguilera", "RED"),
    ("Erick", "Alcázar", "MED"),
    ("Rosa", "Alpire", "COM"),
    ("Julián", "Añez", "RED"),
    ("Silvia", "Arce", "MED"),
    ("Lucía", "Ávila", "SIS"),
    ("Lucía", "Ávila", "RED"),
    ("Noemí", "Burgos", "SIS"),
    ("Noemí", "Burgos", "RED"),
    ("Sonia", "Bustillos", "SIS"),
    ("Sonia", "Bustillos", "RED"),
    ("Rocío", "Calvimontes Zurita", "DER"),
    ("Lucía", "Camacho", "COM"),
    ("Alejandra", "Carrasco", "SIS"),
    ("Alejandra", "Carrasco", "RED"),
    ("Ángela", "Chávez", "SIS"),
    ("Ángela", "Chávez", "RED"),
    ("Ricardo", "Claros", "SIS"),
    ("Ricardo", "Claros", "RED"),
    ("Ignacio", "Daza", "SIS"),
    ("Ignacio", "Daza", "RED"),
    ("Ignacio", "Daza", "MED"),
    ("Manuel", "Egüez", "SIS"),
    ("Manuel", "Egüez", "RED"),
    ("Alicia", "Fernández", "RED"),
    ("Juana", "Ferrufino", "SIS"),
    ("Juana", "Ferrufino", "RED"),
    ("Julián", "Ferrufino", "SIS"),
    ("Julián", "Ferrufino", "RED"),
    ("Olga", "Galarza", "SIS"),
    ("Olga", "Galarza", "RED"),
    ("Ramiro", "Gareca", "SIS"),
    ("Ramiro", "Gareca", "RED"),
    ("Samuel", "Herbas", "COM"),
    ("Bruno", "Ibáñez", "SIS"),
    ("Bruno", "Ibáñez", "RED"),
    ("Tatiana", "Landa", "SIS"),
    ("Tatiana", "Landa", "RED"),
    ("Patricia", "Leaños", "SIS"),
    ("Valeria", "Leaños", "SIS"),
    ("Martín", "Loayza", "SIS"),
    ("Martín", "Loayza", "RED"),
    ("Jhonny", "Medina", "RED"),
    ("Gregorio", "Mercado", "SIS"),
    ("Gregorio", "Mercado", "RED"),
    ("Kevin", "Nava", "DER"),
    ("Lorena", "Núñez", "SIS"),
    ("Lorena", "Núñez", "RED"),
    ("Eduardo", "Ojopi", "SIS"),
    ("Eduardo", "Ojopi", "RED"),
    ("Óscar", "Ojopi", "SIS"),
    ("Óscar", "Ojopi", "RED"),
    ("Helen", "Oporto", "SIS"),
    ("Helen", "Oporto", "RED"),
    ("Claudia", "Paniagua", "SIS"),
    ("Claudia", "Paniagua", "RED"),
    ("Gladys", "Pinto", "MED"),
    ("Octavio", "Ramallo", "MED"),
    ("Dayana", "Rojas", "SIS"),
    ("Dayana", "Rojas", "RED"),
    ("Elena", "Rueda", "SIS"),
    ("Elena", "Rueda", "RED"),
    ("Fabiola", "Sandoval", "SIS"),
    ("Fabiola", "Sandoval", "RED"),
    ("Gregorio", "Sanjinés", "SIS"),
    ("Gregorio", "Sanjinés", "RED"),
    ("Cristina", "Sejas", "MKT"),
    ("Fernando", "Terrazas", "MED"),
    ("Carlos", "Toledo", "SIS"),
    ("Carlos", "Toledo", "RED"),
    ("Armando", "Vásquez", "SIS"),
    ("Armando", "Vásquez", "RED"),
    ("Felipe", "Velasco", "SIS"),
    ("Felipe", "Velasco", "RED"),
    ("Manuel", "Velasco", "SIS"),
    ("Manuel", "Velasco", "RED"),
    ("Juan Carlos", "Villarroel", "SIS"),
    ("Juan Carlos", "Villarroel", "RED"),
    ("Jorge", "Zabala", "SIS"),
    ("Jorge", "Zabala", "RED"),
    ("Gonzalo", "Zeballos", "MKT"),
]

# (nombres, apellidos, materia)
DOCENTE_MATERIAS = [
    ("Adrián", "Balcázar", "Cálculo I"),
    ("Alejandra", "Carrasco", "Administración de Base de Datos I"),
    ("Alejandra", "Carrasco", "Estructuras Discretas"),
    ("Alejandra", "Carrasco", "Hardware, Software y Redes"),
    ("Alejandra", "Carrasco", "Programación Básica"),
    ("Alejandra", "Carrasco", "Programación II"),
    ("Alejandra", "Carrasco", "Sistemas Digitales I"),
    ("Alejandra", "Carrasco", "Sistemas Digitales II"),
    ("Alejandra", "Carrasco", "Sistemas Operativos I"),
    ("Alejandra", "Carrasco", "Taller de Sistemas Operativos I"),
    ("Alicia", "Fernández", "Antenas y Propagación"),
    ("Alicia", "Fernández", "Redes Inalámbricas y Móviles"),
    ("Alicia", "Fernández", "Sistemas de Radiocomunicación II"),
    ("Ángela", "Chávez", "Dibujo Computarizado"),
    ("Armando", "Vásquez", "Programación II"),
    ("Armando", "Vásquez", "Sistemas de Información III"),
    ("Bruno", "Ibáñez", "Informática Educativa"),
    ("Bruno", "Ibáñez", "Modalidad de Grado - Proyectos"),
    ("Carlos", "Toledo", "Campos Electromagnéticos"),
    ("Carlos", "Toledo", "Dibujo Computarizado"),
    ("Claudia", "Paniagua", "Administración de Base de Datos I"),
    ("Claudia", "Paniagua", "Aplicaciones Móviles"),
    ("Claudia", "Paniagua", "Diseño Web II"),
    ("Claudia", "Paniagua", "Programación Web I"),
    ("Claudia", "Paniagua", "Sistemas de Información III"),
    ("Cristina", "Sejas", "Planificación de Marketing"),
    ("Dayana", "Rojas", "Administración de Base de Datos I"),
    ("Dayana", "Rojas", "Desarrollo de Sistemas I"),
    ("Dayana", "Rojas", "Diseño Web I"),
    ("Dayana", "Rojas", "Inteligencia de Negocios"),
    ("Dayana", "Rojas", "Sistemas de Información I"),
    ("Dayana", "Ugarte", "Diseño Gráfico"),
    ("Edgar", "Aguilera", "Análisis de Sistemas y Señales"),
    ("Edgar", "Aguilera", "Estructuras Discretas"),
    ("Edgar", "Aguilera", "Instalación y Certificación de Redes"),
    ("Edgar", "Aguilera", "Redes I"),
    ("Edgar", "Aguilera", "Redes II"),
    ("Edgar", "Aguilera", "Sistemas Digitales II"),
    ("Edgar", "Aguilera", "Sistemas de Comunicación Óptica"),
    ("Edgar", "Aguilera", "Sistemas de Radiocomunicación I"),
    ("Edgar", "Aguilera", "Sistemas de Radiocomunicación II"),
    ("Edgar", "Aguilera", "Tecnologías Inalámbricas"),
    ("Eduardo", "Ojopi", "Hardware, Software y Redes"),
    ("Eduardo", "Ojopi", "Ingeniería de Software II"),
    ("Eduardo", "Ojopi", "Modalidad de Grado - Examen de Grado Redes"),
    ("Eduardo", "Ojopi", "Programación Básica"),
    ("Eduardo", "Ojopi", "Seguridad en Redes"),
    ("Eduardo", "Ojopi", "Sistemas Operativos II"),
    ("Eduardo", "Ojopi", "Taller de Sistemas Operativos I"),
    ("Eduardo", "Ojopi", "Taller de Sistemas Operativos II"),
    ("Elena", "Rueda", "Inglés Técnico I"),
    ("Elena", "Rueda", "Inglés Técnico II"),
    ("Erick", "Alcázar", "Medicina (laboratorio)"),
    ("Fabiola", "Sandoval", "Desarrollo de Sistemas I"),
    ("Fabiola", "Sandoval", "Ingeniería de Software I"),
    ("Fabiola", "Sandoval", "Modalidad de Grado - Examen de Grado Sistemas"),
    ("Fabiola", "Sandoval", "Sistemas de Información II"),
    ("Felipe", "Velasco", "Estructuras Discretas"),
    ("Felipe", "Velasco", "Hardware, Software y Redes"),
    ("Felipe", "Velasco", "Informática Educativa"),
    ("Felipe", "Velasco", "Programación Básica"),
    ("Fernando", "Terrazas", "Medicina (laboratorio)"),
    ("Gladys", "Pinto", "Medicina (laboratorio)"),
    ("Gregorio", "Mercado", "Hardware, Software y Redes"),
    ("Gregorio", "Mercado", "Informática Educativa"),
    ("Gregorio", "Mercado", "Taller de Redes"),
    ("Gregorio", "Mercado", "Tecnologías Inalámbricas"),
    ("Gregorio", "Sanjinés", "Base de Datos II"),
    ("Gregorio", "Sanjinés", "Circuitos Eléctricos II"),
    ("Gregorio", "Sanjinés", "Desarrollo de Sistemas I"),
    ("Gregorio", "Sanjinés", "Estructura de Datos"),
    ("Gregorio", "Sanjinés", "Estructuras Discretas"),
    ("Gregorio", "Sanjinés", "Programación Básica"),
    ("Gregorio", "Sanjinés", "Programación I"),
    ("Gregorio", "Sanjinés", "Programación IV"),
    ("Gregorio", "Sanjinés", "Sistemas Digitales I"),
    ("Gregorio", "Sanjinés", "Sistemas Digitales II"),
    ("Gregorio", "Sanjinés", "Sistemas Operativos I"),
    ("Gregorio", "Sanjinés", "Sistemas de Información III"),
    ("Helen", "Oporto", "Aplicaciones Móviles"),
    ("Helen", "Oporto", "Programación Básica"),
    ("Helen", "Oporto", "Sistemas de Información II"),
    ("Helen", "Oporto", "Sistemas de Información III"),
    ("Helen", "Oporto", "Tecnología Web II"),
    ("Ignacio", "Daza", "Base de Datos I"),
    ("Ignacio", "Daza", "Base de Datos II"),
    ("Ignacio", "Daza", "Desarrollo de Sistemas II"),
    ("Ignacio", "Daza", "Hardware, Software y Redes"),
    ("Ignacio", "Daza", "Medicina (laboratorio)"),
    ("Ignacio", "Daza", "Programación Básica"),
    ("Ignacio", "Daza", "Seguridad Informática"),
    ("Ignacio", "Daza", "Sistemas Operativos I"),
    ("Ignacio", "Daza", "Sistemas de Información I"),
    ("Ignacio", "Daza", "Tecnología de Base de Datos I"),
    ("Jhonny", "Medina", "Fundamentos de Sistemas de Comunicación"),
    ("Jhonny", "Medina", "Informática Educativa"),
    ("Jhonny", "Medina", "Redes I"),
    ("Jhonny", "Medina", "Redes IV"),
    ("Jhonny", "Medina", "Seguridad Informática"),
    ("Jhonny", "Medina", "Seguridad en Redes"),
    ("Jorge", "Zabala", "Aplicaciones Móviles"),
    ("Jorge", "Zabala", "Base de Datos I"),
    ("Jorge", "Zabala", "Diseño Web I"),
    ("Jorge", "Zabala", "Inteligencia Artificial"),
    ("Jorge", "Zabala", "Programación Básica"),
    ("Jorge", "Zabala", "Programación III"),
    ("Jorge", "Zabala", "Sistemas Multimedia"),
    ("Jorge", "Zabala", "Tecnología Web II"),
    ("Juana", "Ferrufino", "Administración de Base de Datos I"),
    ("Juana", "Ferrufino", "Base de Datos I"),
    ("Juana", "Ferrufino", "Informática Educativa"),
    ("Juana", "Ferrufino", "Programación I"),
    ("Juana", "Ferrufino", "Programación II"),
    ("Juana", "Ferrufino", "Programación IV"),
    ("Juana", "Ferrufino", "Tecnología Web I"),
    ("Juana", "Ferrufino", "Tecnología Web II"),
    ("Juana", "Ferrufino", "Tecnología de Base de Datos I"),
    ("Julián", "Añez", "Programación Básica"),
    ("Julián", "Añez", "Sistemas de Radiocomunicación I"),
    ("Julián", "Ferrufino", "Base de Datos I"),
    ("Julián", "Ferrufino", "Estadística Descriptiva"),
    ("Julián", "Ferrufino", "Estadística Inferencial"),
    ("Julián", "Ferrufino", "Hardware, Software y Redes"),
    ("Julián", "Ferrufino", "Programación Básica"),
    ("Julián", "Ferrufino", "Programación Numérica"),
    ("Julián", "Ferrufino", "Programación de Aplicaciones"),
    ("Karen", "Yucra", "Deontología"),
    ("Leonardo", "Toledo", "Estadística Inferencial"),
    ("Lorena", "Núñez", "Auditoría de Sistemas"),
    ("Lorena", "Núñez", "Base de Datos II"),
    ("Lorena", "Núñez", "Diseño Web I"),
    ("Lorena", "Núñez", "Ingeniería de Software I"),
    ("Lorena", "Núñez", "Inteligencia Artificial"),
    ("Lorena", "Núñez", "Inteligencia de Negocios"),
    ("Lorena", "Núñez", "Programación IV"),
    ("Lorena", "Núñez", "Programación Web II"),
    ("Lorena", "Núñez", "Sistemas de Información I"),
    ("Lorena", "Núñez", "Sistemas de Información II"),
    ("Lorena", "Núñez", "Taller de Redes"),
    ("Lorena", "Núñez", "Tecnología Web II"),
    ("Lucía", "Ávila", "Programación I"),
    ("Lucía", "Camacho", "Investigación de Mercado I"),
    ("Manuel", "Egüez", "Diseño Web I"),
    ("Manuel", "Egüez", "Estructuras Discretas"),
    ("Manuel", "Egüez", "Programación Básica"),
    ("Manuel", "Egüez", "Programación I"),
    ("Manuel", "Egüez", "Sistemas Operativos I"),
    ("Manuel", "Velasco", "Hardware, Software y Redes"),
    ("Martín", "Loayza", "Electrónica II"),
    ("Martín", "Loayza", "Hardware, Software y Redes"),
    ("Martín", "Loayza", "Redes I"),
    ("Martín", "Loayza", "Redes II"),
    ("Martín", "Loayza", "Redes III"),
    ("Martín", "Loayza", "Seguridad Informática"),
    ("Martín", "Loayza", "Sistemas Operativos II"),
    ("Martín", "Loayza", "Taller de Sistemas Operativos II"),
    ("Juan Carlos", "Villarroel", "Hardware, Software y Redes"),
    ("Juan Carlos", "Villarroel", "Informática Educativa"),
    ("Juan Carlos", "Villarroel", "Ingeniería de Software I"),
    ("Juan Carlos", "Villarroel", "Ingeniería de Software II"),
    ("Juan Carlos", "Villarroel", "Programación Básica"),
    ("Juan Carlos", "Villarroel", "Programación I"),
    ("Juan Carlos", "Villarroel", "Programación II"),
    ("Noemí", "Burgos", "Análisis de Sistemas y Señales"),
    ("Noemí", "Burgos", "Electrónica II"),
    ("Noemí", "Burgos", "Hardware, Software y Redes"),
    ("Noemí", "Burgos", "Medios de Transmisión"),
    ("Noemí", "Burgos", "Modalidad de Grado - Examen de Grado Redes"),
    ("Noemí", "Burgos", "Programación Básica"),
    ("Noemí", "Burgos", "Redes I"),
    ("Noemí", "Burgos", "Redes II"),
    ("Noemí", "Burgos", "Sistemas Digitales II"),
    ("Noemí", "Burgos", "Sistemas de Radiocomunicación II"),
    ("Octavio", "Ramallo", "Medicina (laboratorio)"),
    ("Olga", "Galarza", "Informática Educativa"),
    ("Olga", "Galarza", "Programación Básica"),
    ("Olga", "Galarza", "Programación II"),
    ("Olga", "Galarza", "Programación III"),
    ("Olga", "Galarza", "Programación IV"),
    ("Óscar", "Ojopi", "Estructuras Discretas"),
    ("Óscar", "Ojopi", "Inglés Técnico I"),
    ("Óscar", "Ojopi", "Inglés Técnico II"),
    ("Patricia", "Leaños", "Estructura de Datos"),
    ("Patricia", "Leaños", "Tecnología de Base de Datos I"),
    ("Ramiro", "Gareca", "Administración de Base de Datos I"),
    ("Ramiro", "Gareca", "Base de Datos II"),
    ("Ramiro", "Gareca", "Desarrollo de Sistemas II"),
    ("Ramiro", "Gareca", "Diseño Web II"),
    ("Ramiro", "Gareca", "Programación I"),
    ("Ramiro", "Gareca", "Programación Web II"),
    ("Ramiro", "Gareca", "Sistemas Digitales II"),
    ("Ricardo", "Claros", "Inglés Técnico I"),
    ("Ricardo", "Claros", "Inglés Técnico II"),
    ("Rocío", "Calvimontes Zurita", "Derecho Administrativo y Regulatorio"),
    ("Rocío", "Calvimontes Zurita", "Derecho de Hidrocarburos"),
    ("Rodolfo", "Coca", "Herramientas Digitales"),
    ("Rodolfo", "Espinoza", "Herramientas Digitales"),
    ("Rosa", "Alpire", "Investigación de Mercado I"),
    ("Samuel", "Herbas", "Trading"),
    ("Silvia", "Arce", "Medicina (laboratorio)"),
    ("Sonia", "Bustillos", "Desarrollo de Sistemas I"),
    ("Sonia", "Bustillos", "Diseño Web II"),
    ("Sonia", "Bustillos", "Inteligencia Artificial"),
    ("Sonia", "Bustillos", "Modalidad de Grado - Examen de Grado Sistemas"),
    ("Sonia", "Bustillos", "Programación I"),
    ("Sonia", "Bustillos", "Programación II"),
    ("Sonia", "Bustillos", "Programación Web I"),
    ("Sonia", "Bustillos", "Programación Web II"),
    ("Sonia", "Bustillos", "Sistemas Operativos I"),
    ("Sonia", "Bustillos", "Sistemas de Información I"),
    ("Sonia", "Bustillos", "Taller de Sistemas Operativos I"),
    ("Sonia", "Bustillos", "Tecnología Web I"),
    ("Sonia", "Bustillos", "Tecnología de Base de Datos I"),
    ("Tatiana", "Landa", "Auditoría de Sistemas"),
    ("Tomás", "Ávila", "Investigación Operativa I"),
    ("Valeria", "Leaños", "Administración de Base de Datos I"),
    ("Valeria", "Leaños", "Desarrollo de Sistemas II"),
    ("Valeria", "Leaños", "Estructura de Datos"),
    ("Valeria", "Leaños", "Ingeniería de Software I"),
    ("Valeria", "Leaños", "Ingeniería de Software II"),
    ("Valeria", "Leaños", "Programación Web I"),
    ("Valeria", "Leaños", "Sistemas de Información II"),
    ("Valeria", "Leaños", "Tecnología Web I"),
]
