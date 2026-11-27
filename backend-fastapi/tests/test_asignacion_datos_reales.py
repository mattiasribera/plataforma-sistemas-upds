"""Real catalog data ported from franconex/ASIGNACION_DE-HORARIOS (scripts 36, 39).

The data migrations reconcile what is already in the database with the real
inventory and catalogs: they insert what is missing, drop test rows nothing
references, and never delete a row out from under its references. They must be
idempotent (running the SQL again changes nothing).
"""

import importlib.util
from pathlib import Path
from types import ModuleType

from sqlalchemy import text

from app.db.base import SessionLocal

VERSIONS = Path(__file__).resolve().parent.parent / "alembic" / "versions"

# Script 39: (lab, student PCs, capacity)
INVENTARIO = {
    "LAB-01": (20, 30),
    "LAB-02": (30, 48),
    "LAB-03": (20, 28),
    "LAB-04": (12, 24),
    "LAB-05": (20, 40),
    "LAB-06": (25, 40),
    "LAB-07": (25, 35),
    "LAB-08": (25, 40),
    "LAB-09": (30, 45),
    "LAB-10": (30, 50),
}


def _migration(prefix: str) -> ModuleType:
    path = next(VERSIONS.glob(f"{prefix}_*.py"))
    spec = importlib.util.spec_from_file_location(path.stem, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _inventario(db) -> dict[str, tuple[int, int, int]]:
    """lab -> (capacity, active student PCs, docente PCs)."""
    sql = text(
        """
        select a.codigo, a.capacidad,
               count(p.id) filter (where not p.es_docente and p.estado <> 'baja'),
               count(p.id) filter (where p.es_docente)
          from horarios.ambientes a
          left join horarios.ambiente_pcs p on p.ambiente_id = a.id
         where a.codigo = any(:codigos)
         group by a.codigo, a.capacidad
        """
    )
    found = db.execute(sql, {"codigos": list(INVENTARIO)}).all()
    return {r[0]: (r[1], r[2], r[3]) for r in found}


def test_labs_have_the_real_inventory() -> None:
    with SessionLocal() as db:
        inventario = _inventario(db)
    assert inventario == {
        codigo: (capacidad, pcs, 1) for codigo, (pcs, capacidad) in INVENTARIO.items()
    }


def test_pc_reconciliation_keeps_referenced_surplus_and_is_idempotent() -> None:
    upgrade = _migration("0031").UPGRADE
    with SessionLocal() as db:
        try:
            lab = db.execute(
                text("select id from horarios.ambientes where codigo = 'LAB-01'")
            ).scalar_one()
            insert_pc = text(
                "insert into horarios.ambiente_pcs (ambiente_id, etiqueta, orden)"
                " values (:lab, :etiqueta, 99) returning id"
            )
            libre = db.execute(insert_pc, {"lab": lab, "etiqueta": "SCPC198"}).scalar()
            usada = db.execute(insert_pc, {"lab": lab, "etiqueta": "SCPC199"}).scalar()
            atencion = db.execute(
                text(
                    "insert into horarios.atenciones"
                    " (ambiente_id, pc_id, tipo, descripcion, estado)"
                    " values (:lab, :pc, 'docente', 'prueba datos reales', 'resuelto')"
                    " returning id"
                ),
                {"lab": lab, "pc": usada},
            ).scalar()

            db.execute(text(upgrade))
            db.execute(text(upgrade))

            estados = dict(
                db.execute(
                    text(
                        "select id, estado from horarios.ambiente_pcs"
                        " where id = any(:ids)"
                    ),
                    {"ids": [libre, usada]},
                ).all()
            )
            assert estados == {usada: "baja"}
            pc_de_atencion = db.execute(
                text("select pc_id from horarios.atenciones where id = :id"),
                {"id": atencion},
            ).scalar()
            assert pc_de_atencion == usada
            assert _inventario(db)["LAB-01"] == (30, 20, 1)
        finally:
            db.rollback()


# --- script 36: real catalogs ---------------------------------------------------


def _conteos(db) -> dict[str, int]:
    tablas = (
        "carreras",
        "docentes",
        "materias",
        "docente_carreras",
        "docente_materias",
    )
    return {
        t: db.execute(text(f"select count(*) from horarios.{t}")).scalar()
        for t in tablas
    }


def test_catalogs_hold_the_real_data() -> None:
    datos = _migration("0032")
    with SessionLocal() as db:
        siglas = set(
            db.execute(
                text("select sigla from horarios.carreras where activo")
            ).scalars()
        )
        assert {sigla for _, sigla, _ in datos.CARRERAS} <= siglas
        assert "Ciencias de la Comunicación Social" in set(
            db.execute(text("select nombre from horarios.carreras")).scalars()
        )
        docentes = set(
            db.execute(text("select nombres, apellidos from horarios.docentes")).all()
        )
        assert set(datos.DOCENTES) <= docentes
        materias = set(
            db.execute(text("select nombre from horarios.materias")).scalars()
        )
        assert set(datos.MATERIAS) <= materias
        enlaces = db.execute(
            text(
                """select count(*) from horarios.docente_materias dm
                     join horarios.docentes d on d.id = dm.docente_id
                     join horarios.materias m on m.id = dm.materia_id
                    where d.apellidos = 'Carrasco' and d.nombres = 'Alejandra'"""
            )
        ).scalar()
        assert enlaces >= 5


def test_catalog_reconciliation_merges_duplicates_and_is_idempotent() -> None:
    datos = _migration("0032")
    with SessionLocal() as db:
        try:
            # The catalogs keep changing after 0032 ran (docentes added through
            # the app, outside its real list): reconcile them first, inside this
            # rolled-back session, so the counts below only see the seeded rows.
            datos.reconciliar(db.connection())
            antes = _conteos(db)
            docentes_previos = set(
                db.execute(
                    text("select concat_ws(' ', nombres, apellidos) from horarios.docentes")
                ).scalars()
            )
            real = db.execute(
                text(
                    "select id from horarios.docentes"
                    " where nombres = 'Edgar' and apellidos = 'Aguilera'"
                )
            ).scalar_one()
            insert_docente = text(
                "insert into horarios.docentes (nombres, apellidos)"
                " values (:n, :a) returning id"
            )
            duplicado = db.execute(
                insert_docente, {"n": " edgar", "a": "AGUILERA "}
            ).scalar()
            huerfano = db.execute(
                insert_docente, {"n": "Prueba", "a": "Sin Par Real"}
            ).scalar()
            libre = db.execute(insert_docente, {"n": "Prueba", "a": "Libre"}).scalar()
            lab = db.execute(
                text("select id from horarios.ambientes where codigo = 'LAB-01'")
            ).scalar_one()
            insert_atencion = text(
                "insert into horarios.atenciones"
                " (ambiente_id, docente_id, tipo, descripcion, estado)"
                " values (:lab, :d, 'docente', 'prueba catalogos', 'resuelto')"
                " returning id"
            )
            a1 = db.execute(insert_atencion, {"lab": lab, "d": duplicado}).scalar()
            a2 = db.execute(insert_atencion, {"lab": lab, "d": huerfano}).scalar()
            db.execute(
                text(
                    "insert into horarios.materias (nombre) values ('ZZ prueba libre')"
                )
            )

            informe = datos.reconciliar(db.connection())
            assert informe["docentes"]["duplicados"] == 1
            assert informe["docentes"]["reasignadas"] == 1
            # Kept rows come in id order: the referenced orphan seeded here is the
            # newest one. Anything before it is a non-catalog docente the database
            # already had and references (a production copy has some).
            conservadas = informe["docentes"]["conservadas"]
            assert conservadas[-1] == "Prueba Sin Par Real"
            assert set(conservadas[:-1]) <= docentes_previos
            assert "Prueba Libre" not in conservadas
            assert informe["materias"]["borradas"] == 1
            docente_de = text(
                "select docente_id from horarios.atenciones where id = :id"
            )
            assert db.execute(docente_de, {"id": a1}).scalar() == real
            assert db.execute(docente_de, {"id": a2}).scalar() == huerfano
            existen = set(
                db.execute(
                    text("select id from horarios.docentes where id = any(:ids)"),
                    {"ids": [duplicado, huerfano, libre]},
                ).scalars()
            )
            assert existen == {huerfano}

            again = datos.reconciliar(db.connection())
            for tabla in ("carreras", "docentes", "materias"):
                cambios = {k: v for k, v in again[tabla].items() if k != "conservadas"}
                assert set(cambios.values()) == {0}, (tabla, again[tabla])
            assert set(again["enlaces"].values()) == {0}
            assert _conteos(db) == {**antes, "docentes": antes["docentes"] + 1}
        finally:
            db.rollback()
