import os

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.db.base import SessionLocal
from app.main import app
from app.models.area import Area
from app.models.grupo_padre import GrupoPadre


def _token() -> str:
    r = TestClient(app).post(
        "/api/auth/login",
        json={
            "email": "rodrigo.saavedra@demo.upds.test",
            "password": os.environ["SEED_PASSWORD"],
        },
    )
    assert r.status_code == 200, r.text
    return r.json()["token"]


client = TestClient(app, headers={"Authorization": f"Bearer {_token()}"})


def _padres_por_orden() -> list[str]:
    with SessionLocal() as db:
        return list(db.scalars(select(GrupoPadre.nombre).order_by(GrupoPadre.orden)))


def _areas_activas_por_nombre() -> list[str]:
    """Active area names in the database's own collation, which is what the API
    sorts by (Python's sorted() compares code points and puts 'AD' before 'Ac')."""
    with SessionLocal() as db:
        return list(
            db.scalars(select(Area.nombre).where(Area.activo.is_(True)).order_by(Area.nombre))
        )


def test_grupos_padres_orden():
    r = client.get("/api/jerarquia/grupos-padres")
    assert r.status_code == 200
    nombres = [p["nombre"] for p in r.json()]
    # The sector names are catalog data the Jefe can rename: the contract is
    # that they come in their configured `orden`.
    assert len(nombres) > 0
    assert nombres == _padres_por_orden()


def test_arbol_forma_y_conteos():
    r = client.get("/api/jerarquia/arbol")
    assert r.status_code == 200
    data = r.json()
    assert set(data) == {"padres", "grupos", "areas"}
    assert [p["nombre"] for p in data["padres"]] == _padres_por_orden()
    assert len(data["areas"]) > 0
    assert all(a["activo"] for a in data["areas"])
    nombres = [a["nombre"] for a in data["areas"]]
    assert nombres == _areas_activas_por_nombre()
    assert set(data["areas"][0]) == {
        "id",
        "grupo_padre_id",
        "grupo_id",
        "nombre",
        "codigo",
        "activo",
        "criticidad",
    }


def test_filtros_coherentes():
    todo = client.get("/api/jerarquia/grupos").json()
    filtrado = client.get("/api/jerarquia/grupos", params={"grupo_padre_id": 1}).json()
    assert 0 < len(filtrado) <= len(todo)
    assert all(g["grupo_padre_id"] == 1 for g in filtrado)
    gid = filtrado[0]["id"]
    areas = client.get("/api/jerarquia/areas", params={"grupo_id": gid}).json()
    assert all(a["grupo_id"] == gid for a in areas)


def test_areas_legacy_contiene_extras():
    r = client.get("/api/areas")
    assert r.status_code == 200
    areas = r.json()
    assert "Aula B-02" in areas
    assert "Plaza UPDS" in areas
    assert areas == sorted(areas)
