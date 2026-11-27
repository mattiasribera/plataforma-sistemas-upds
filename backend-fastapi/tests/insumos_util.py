"""Shared helpers of the insumos tests (test_insumos*.py, migration 0051).

Builds on `tests.activos_util.Entorno` (users, sector, áreas) and also removes
the insumos, their movements (the ledger refuses deletes unless the
transaction sets `app.purga_insumos`), the `stock_bajo` avisos and the
AuditoriaCambios rows they produced. Insumos created by the tests carry the
`ZZINS-` code prefix.
"""

from typing import cast, override

from sqlalchemy import text

from app.db.base import SessionLocal
from tests.activos_util import API, Entorno, ejecutar_como, entero

URL = f"{API}/insumos"
PREFIX = "ZZINS-"


class EntornoInsumos(Entorno):
    """`Entorno` plus the insumos rows of the test."""

    @override
    def limpiar(self) -> None:
        with SessionLocal() as db:
            ids = cast(
                list[int],
                list(
                    db.execute(
                        text(
                            "select id from horarios.insumos where codigo like :p || '%'"
                        ),
                        {"p": PREFIX},
                    ).scalars()
                ),
            ) or [-1]
            _ = db.execute(text("select set_config('app.purga_insumos', '1', true)"))
            pasos: list[tuple[str, dict[str, object]]] = [
                (
                    "delete from horarios.insumos_movimientos where insumo_id = any(:i)",
                    {"i": ids},
                ),
                (
                    "delete from horarios.avisos where tipo = 'stock_bajo'"
                    + " and titulo like '%' || :p || '%'",
                    {"p": PREFIX},
                ),
                ("delete from horarios.insumos where id = any(:i)", {"i": ids}),
            ]
            for sql, params in pasos:
                _ = db.execute(text(sql), params)
            db.commit()
        super().limpiar()


_INSERT = """
insert into horarios.insumos (codigo, nombre, tipo, unidad, stock_minimo)
values (:codigo, :nombre, :tipo, :unidad, :minimo) returning id
"""

_MOVIMIENTO = """
insert into horarios.insumos_movimientos
       (insumo_id, tipo_movimiento, cantidad, motivo, atencion_id, activo_id, area_id)
values (:insumo, :tipo, :cantidad, :motivo, :atencion, :activo, :area) returning id
"""


def insumo(
    codigo: str, minimo: int = 0, unidad: str = "unidad", tipo: str = "toner"
) -> int:
    """A catalogue row inserted directly (no session user)."""
    return entero(
        ejecutar_como(
            None,
            _INSERT,
            {
                "codigo": f"{PREFIX}{codigo}",
                "nombre": f"Insumo {codigo}",
                "tipo": tipo,
                "unidad": unidad,
                "minimo": minimo,
            },
        )
    )


def movimiento(
    usuario_id: int | None,
    insumo_id: int,
    tipo: str,
    cantidad: int,
    motivo: str | None = None,
    **extra: object,
) -> int:
    """A ledger row inserted as `usuario_id` (app.usuario_id), committed."""
    params: dict[str, object] = {
        "insumo": insumo_id,
        "tipo": tipo,
        "cantidad": cantidad,
        "motivo": motivo,
        "atencion": None,
        "activo": None,
        "area": None,
        **extra,
    }
    return entero(ejecutar_como(usuario_id, _MOVIMIENTO, params))
