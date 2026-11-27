"""Shared helpers of the actas de entrega tests (test_actas*.py, migration 0052).

Builds on `tests.insumos_util.EntornoInsumos` (users, sector, áreas, insumos)
and first removes the actas emitted by this test's users (items cascade, the
ledger's `acta_id` is nulled by the FK), their stored signatures, and puts the
per-year counter of `actas_correlativos` back to its value before the test.
"""

from typing import cast, override

from sqlalchemy import text

from app.db.base import SessionLocal
from app.services.asignacion import fotos
from tests.activos_util import API, ejecutar_como, entero, valor
from tests.insumos_util import EntornoInsumos

URL = f"{API}/actas"
CARPETA_FIRMAS = "actas"

_ANIO_LA_PAZ = "extract(year from now() at time zone 'America/La_Paz')::integer"


def anio_actual() -> int:
    return entero(valor(f"select {_ANIO_LA_PAZ}"))


def correlativo(anio: int) -> int | None:
    dato = valor("select ultimo from horarios.actas_correlativos where anio = :a", {"a": anio})
    return cast(int | None, dato)


class EntornoActas(EntornoInsumos):
    """`EntornoInsumos` plus the actas, signatures and counter of the test."""

    def __init__(self) -> None:
        super().__init__()
        self.anio: int = anio_actual()
        self.correlativo_inicial: int | None = correlativo(self.anio)

    @override
    def limpiar(self) -> None:
        uids = self.usuarios or [-1]
        with SessionLocal() as db:
            firmas = cast(
                list[str | None],
                list(
                    db.execute(
                        text(
                            "select firma_path from horarios.actas"
                            + " where emisor_id = any(:u) or area_id in"
                            + ' (select "Id" from "Areas" where "GrupoPadreId" = :gp)'
                        ),
                        {"u": uids, "gp": self.sector or -1},
                    ).scalars()
                ),
            )
            _ = db.execute(
                text(
                    "delete from horarios.actas where emisor_id = any(:u) or area_id in"
                    + ' (select "Id" from "Areas" where "GrupoPadreId" = :gp)'
                ),
                {"u": uids, "gp": self.sector or -1},
            )
            if self.correlativo_inicial is None:
                _ = db.execute(
                    text("delete from horarios.actas_correlativos where anio = :a"),
                    {"a": self.anio},
                )
            else:
                _ = db.execute(
                    text("update horarios.actas_correlativos set ultimo = :n where anio = :a"),
                    {"n": self.correlativo_inicial, "a": self.anio},
                )
            db.commit()
        fotos.borrar(firmas, CARPETA_FIRMAS)
        super().limpiar()


_ACTA = """
insert into horarios.actas (area_id, receptor_nombre, emisor_id)
values (:area, :receptor, :emisor) returning id
"""


def acta(emisor_id: int, area_id: int, receptor: str = "Receptor Prueba") -> int:
    """A borrador inserted directly (no session user)."""
    return entero(
        ejecutar_como(None, _ACTA, {"area": area_id, "receptor": receptor, "emisor": emisor_id})
    )


def item(acta_id: int, *, activo: int | None = None, insumo: int | None = None, cantidad: int = 1) -> int:
    return entero(
        ejecutar_como(
            None,
            """
            insert into horarios.actas_items (acta_id, activo_id, insumo_id, cantidad)
            values (:acta, :activo, :insumo, :cantidad) returning id
            """,
            {"acta": acta_id, "activo": activo, "insumo": insumo, "cantidad": cantidad},
        )
    )


def activo(area_id: int, codigo: str, **extra: object) -> int:
    """An office asset inserted directly; `codigo` gets the ZZACT- prefix."""
    columnas = {"codigo_activo": f"ZZACT-{codigo}", "tipo": "pc", "area_id": area_id, **extra}
    return entero(
        ejecutar_como(
            None,
            f"insert into horarios.activos ({', '.join(columnas)})"
            + f" values ({', '.join(':' + c for c in columnas)}) returning id",
            columnas,
        )
    )
