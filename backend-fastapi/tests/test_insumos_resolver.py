"""Resolving a Soporte ticket consumes insumos (POST /api/atenciones/{id}/resolver).

- `insumos: [{insumo_id, cantidad}]` (optional, <= 10 lines, distinct ids,
  cantidad > 0) writes one salida per line in the resolution transaction,
  linked to the ticket, its área and its office asset, motivo "Atención #id";
- sending insumos needs `inventario` editar (403 otherwise, nothing resolved);
- a line above the stock answers 409 and NOTHING changes: the ticket stays
  pending and an escalated lab ticket stays open;
- the ticket answers carry `insumos_usados`.
"""

from collections.abc import Iterator
from typing import cast, override

import httpx
import pytest
from sqlalchemy import text

from app.db.base import SessionLocal
from app.models.usuario import Usuario
from tests.activos_util import API, auth, client, cuerpo, entero, filas, lista, valor
from tests.insumos_util import PREFIX, URL, EntornoInsumos

BATCH = "/api/atenciones/batch"


class EntornoResolver(EntornoInsumos):
    """Also removes the lab (ambiente) created for the escalation case."""

    def __init__(self) -> None:
        super().__init__()
        self.lab: int | None = None

    @override
    def limpiar(self) -> None:
        super().limpiar()  # tickets of the test users go first
        if self.lab is not None:
            with SessionLocal() as db:
                for sql in (
                    "delete from horarios.atenciones where ambiente_id = :l",
                    "delete from horarios.ambiente_pcs where ambiente_id = :l",
                    "delete from horarios.ambientes where id = :l",
                ):
                    _ = db.execute(text(sql), {"l": self.lab})
                db.commit()


@pytest.fixture
def entorno() -> Iterator[EntornoResolver]:
    e = EntornoResolver()
    yield e
    e.limpiar()


def _insumo(usuario: Usuario, codigo: str, stock: int, minimo: int = 0) -> int:
    h = auth(usuario)
    r = client.post(
        URL,
        json={
            "codigo": f"{PREFIX}{codigo}",
            "nombre": f"Insumo {codigo}",
            "tipo": "repuesto",
            "stock_minimo": minimo,
        },
        headers=h,
    )
    assert r.status_code == 201, r.text
    insumo_id = entero(cuerpo(r)["id"])
    if stock:
        r = client.post(
            f"{URL}/{insumo_id}/movimientos",
            json={"tipo_movimiento": "entrada", "cantidad": stock},
            headers=h,
        )
        assert r.status_code == 201, r.text
    return insumo_id


def _pendiente(usuario: Usuario, area: int, activo: int | None = None) -> int:
    marca = f"{PREFIX}ticket-{usuario.id}-{area}-{activo}"
    item: dict[str, object] = {
        "area_id": area,
        "medio_solicitud": "Interno",
        "usuario_solicitante": "ADM",
        "categoria": "Hardware",
        "descripcion": marca,
        "estado": "pendiente",
        "activo_id": activo,
    }
    r = client.post(BATCH, json={"atenciones": [item]}, headers=auth(usuario))
    assert r.status_code == 200, r.text
    return entero(
        valor(
            'select max("Id") from "Atenciones" where "Descripcion" = :d', {"d": marca}
        )
    )


def _resolver(
    usuario: Usuario, ticket: int, insumos: list[dict[str, int]]
) -> httpx.Response:
    return client.post(
        f"/api/atenciones/{ticket}/resolver",
        json={"solucion": "Cambio de pieza", "insumos": insumos},
        headers=auth(usuario),
    )


def _stock(insumo_id: int) -> object:
    return valor(
        "select stock from horarios.v_insumos_stock where id = :i", {"i": insumo_id}
    )


def _estado(ticket: int) -> object:
    return valor('select "Estado" from "Atenciones" where "Id" = :t', {"t": ticket})


def test_resolve_consumes_insumos_linked_to_ticket(entorno: EntornoResolver) -> None:
    tecnico = entorno.usuario("Tecnico")
    area = entorno.area("Caja")
    r = client.post(
        f"{API}/activos",
        json={
            "codigo_activo": f"ZZACT-{entorno.tag}",
            "tipo": "impresora",
            "area_id": area,
        },
        headers=auth(tecnico),
    )
    assert r.status_code == 201, r.text
    activo = entero(cuerpo(r)["id"])
    toner = _insumo(tecnico, "R1", stock=3, minimo=3)
    cable = _insumo(tecnico, "R2", stock=10)
    ticket = _pendiente(tecnico, area, activo)
    r = _resolver(
        tecnico,
        ticket,
        [{"insumo_id": toner, "cantidad": 1}, {"insumo_id": cable, "cantidad": 2}],
    )
    assert r.status_code == 200, r.text
    body = cuerpo(r)
    assert body["estado"] == "resuelta"
    usados = cast(list[dict[str, object]], body["insumos_usados"])
    assert [(u["insumo_id"], u["cantidad"], u["unidad"]) for u in usados] == [
        (toner, 1, "unidad"),
        (cable, 2, "unidad"),
    ]
    assert usados[0]["codigo"] == f"{PREFIX}R1"
    assert (_stock(toner), _stock(cable)) == (2, 8)
    movimientos = filas(
        """
        select tipo_movimiento, area_id, activo_id, motivo, usuario_id
          from horarios.insumos_movimientos where atencion_id = :t order by id
        """,
        {"t": ticket},
    )
    assert (
        movimientos
        == [
            {
                "tipo_movimiento": "salida",
                "area_id": area,
                "activo_id": activo,
                "motivo": f"Atención #{ticket}",
                "usuario_id": tecnico.id,
            }
        ]
        * 2
    )
    # the low-stock aviso fired (3 -> 2 with mínimo 3)
    assert (
        entero(
            valor(
                "select count(*) from horarios.avisos where tipo = 'stock_bajo'"
                + " and titulo like '%' || :c || '%'",
                {"c": f"{PREFIX}R1"},
            )
        )
        >= 1
    )
    # the ticket lists, the movements filter and the asset timeline show it
    r = client.get("/api/atenciones", headers=auth(tecnico))
    assert r.status_code == 200, r.text
    propio = [a for a in lista(r) if a["id"] == ticket]
    assert len(cast(list[object], propio[0]["insumos_usados"])) == 2
    r = client.get(
        f"{URL}/movimientos", params={"atencion_id": ticket}, headers=auth(tecnico)
    )
    assert cuerpo(r)["total"] == 2
    linea = cast(
        list[dict[str, object]],
        cuerpo(client.get(f"{API}/activos/{activo}/historial", headers=auth(tecnico)))[
            "items"
        ],
    )
    assert sorted(str(e["valor_nuevo"]) for e in linea if e["tipo"] == "insumo") == [
        str(ticket),
        str(ticket),
    ]


def test_resolve_without_insumos_is_unchanged(entorno: EntornoResolver) -> None:
    tecnico = entorno.usuario("Tecnico")
    ticket = _pendiente(tecnico, entorno.area("Legal"))
    r = client.post(
        f"/api/atenciones/{ticket}/resolver",
        json={"solucion": "Reinicio"},
        headers=auth(tecnico),
    )
    assert r.status_code == 200, r.text
    assert cuerpo(r)["insumos_usados"] == []


def test_insufficient_stock_rolls_everything_back(entorno: EntornoResolver) -> None:
    tecnico = entorno.usuario("Tecnico")
    ok = _insumo(tecnico, "S1", stock=5)
    escaso = _insumo(tecnico, "S2", stock=1)
    ticket = _pendiente(tecnico, entorno.area("Archivo"))
    r = _resolver(
        tecnico,
        ticket,
        [{"insumo_id": ok, "cantidad": 2}, {"insumo_id": escaso, "cantidad": 2}],
    )
    assert r.status_code == 409, r.text
    assert "Stock insuficiente: quedan 1 unidad" in r.text
    assert f"{PREFIX}S2" in r.text  # which line failed
    assert _estado(ticket) == "pendiente"
    assert (_stock(ok), _stock(escaso)) == (5, 1)
    assert (
        valor(
            "select count(*) from horarios.insumos_movimientos where atencion_id = :t",
            {"t": ticket},
        )
        == 0
    )


def test_insufficient_stock_keeps_the_lab_ticket_open(entorno: EntornoResolver) -> None:
    tecnico = entorno.usuario("Tecnico")
    auxiliar = entorno.usuario("Auxiliar")
    for u in (tecnico, auxiliar):
        assert client.get(f"{API}/me", headers=auth(u)).status_code == 200
    with SessionLocal() as db:
        entorno.lab = cast(
            int,
            db.execute(
                text(
                    "insert into horarios.ambientes (codigo, nombre)"
                    + " values (:c, 'Lab insumos') returning id"
                ),
                {"c": f"{PREFIX}{entorno.tag}"},
            ).scalar_one(),
        )
        db.commit()
    r = client.post(
        f"{API}/atenciones",
        json=[
            {
                "ambiente_id": entorno.lab,
                "tipo": "docente",
                "descripcion": f"{PREFIX}proyector",
                "prioridad": 2,
                "estado": "pendiente",
            }
        ],
        headers=auth(auxiliar),
    )
    assert r.status_code == 201, r.text
    lab_ticket = entero(cast(list[dict[str, object]], r.json())[0]["id"])
    r = client.post(
        f"{API}/atenciones/{lab_ticket}/escalar",
        json={"tecnico_id": tecnico.id},
        headers=auth(auxiliar),
    )
    assert r.status_code == 201, r.text
    soporte = entero(cuerpo(r)["soporte_id"])
    escaso = _insumo(tecnico, "L1", stock=0)
    r = _resolver(tecnico, soporte, [{"insumo_id": escaso, "cantidad": 1}])
    assert r.status_code == 409, r.text
    assert _estado(soporte) == "pendiente"
    lab = filas(
        "select estado, solucion from horarios.atenciones where id = :i",
        {"i": lab_ticket},
    )
    assert lab == [{"estado": "en_proceso", "solucion": None}]
    # with stock it resolves both
    _ = client.post(
        f"{URL}/{escaso}/movimientos",
        json={"tipo_movimiento": "entrada", "cantidad": 1},
        headers=auth(tecnico),
    )
    r = _resolver(tecnico, soporte, [{"insumo_id": escaso, "cantidad": 1}])
    assert r.status_code == 200, r.text
    assert valor(
        "select estado from horarios.atenciones where id = :i", {"i": lab_ticket}
    ) == ("resuelto")


def test_insumos_need_inventario_editar(entorno: EntornoResolver) -> None:
    jefe = entorno.usuario("Jefe")
    decano = entorno.usuario("Decano")  # resolves Soporte tickets, no inventario
    insumo = _insumo(jefe, "P1", stock=4)
    ticket = _pendiente(decano, entorno.area("Decanato"))
    r = _resolver(decano, ticket, [{"insumo_id": insumo, "cantidad": 1}])
    assert r.status_code == 403, r.text
    assert _estado(ticket) == "pendiente"
    assert _stock(insumo) == 4
    r = _resolver(decano, ticket, [])
    assert r.status_code == 200, r.text


@pytest.mark.parametrize(
    "lineas",
    [
        [{"insumo_id": 1, "cantidad": 0}],
        [{"insumo_id": 1, "cantidad": -1}],
        [{"insumo_id": 1, "cantidad": 1}, {"insumo_id": 1, "cantidad": 2}],
        [{"insumo_id": i, "cantidad": 1} for i in range(1, 12)],
        [{"insumo_id": 1}],
    ],
)
def test_resolve_payload_validation(
    lineas: list[dict[str, int]], entorno: EntornoResolver
) -> None:
    tecnico = entorno.usuario("Tecnico")
    ticket = _pendiente(tecnico, entorno.area("Admisiones"))
    r = _resolver(tecnico, ticket, lineas)
    assert r.status_code == 422, r.text
    assert _estado(ticket) == "pendiente"


def test_unknown_or_inactive_insumo_is_refused(entorno: EntornoResolver) -> None:
    tecnico = entorno.usuario("Tecnico")
    inactivo = _insumo(tecnico, "Q1", stock=2)
    r = client.patch(f"{URL}/{inactivo}", json={"activo": False}, headers=auth(tecnico))
    assert r.status_code == 200
    ticket = _pendiente(tecnico, entorno.area("Bienestar"))
    for linea in (
        {"insumo_id": 999999999, "cantidad": 1},
        {"insumo_id": inactivo, "cantidad": 1},
    ):
        r = _resolver(tecnico, ticket, [linea])
        assert r.status_code == 400, r.text
    assert _estado(ticket) == "pendiente"
