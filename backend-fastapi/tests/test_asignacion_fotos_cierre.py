"""S1 (migration 0046, upstream script 44): a shift-close photo lasts 30 days.

`horarios.fn_trg_reporte_foto` sets `foto_expira` to now + 30 days when a
photo is uploaded or replaced (it used to expire at the next 12:00), keeps it
on other updates and clears it with the photo. Checked on a temp table that
uses the same trigger function, so no real report is touched.
"""

from datetime import timedelta
from typing import cast

from sqlalchemy import text

from app.db.base import SessionLocal

_TABLA = """
    create temp table tmp_reporte_foto (id int, foto_path text, foto_expira timestamptz)
    on commit drop
"""
_TRIGGER = """
    create trigger trg_tmp_reporte_foto before insert or update on tmp_reporte_foto
    for each row execute function horarios.fn_trg_reporte_foto()
"""


def _expira_en(sql: str) -> timedelta | None:
    """Runs `sql` on the temp table and returns foto_expira - now()."""
    with SessionLocal() as db:
        _ = db.execute(text(_TABLA))
        _ = db.execute(text(_TRIGGER))
        _ = db.execute(text(sql))
        valor = cast(
            timedelta | None,
            db.execute(
                text("select foto_expira - now() from tmp_reporte_foto where id = 1")
            ).scalar_one(),
        )
        db.rollback()
    return valor


def test_new_photo_expires_in_30_days() -> None:
    falta = _expira_en(
        "insert into tmp_reporte_foto (id, foto_path) values (1, 'a/b.webp')"
    )
    assert falta is not None
    assert timedelta(days=29, hours=23) < falta <= timedelta(days=30)


def test_replacing_the_photo_restarts_and_other_updates_keep_it() -> None:
    reemplazo = _expira_en(
        """
        insert into tmp_reporte_foto (id, foto_path, foto_expira)
             values (1, 'a/b.webp', null);
        update tmp_reporte_foto set foto_expira = now() + interval '1 day';
        update tmp_reporte_foto set foto_path = 'a/c.webp';
        """
    )
    assert reemplazo is not None and reemplazo > timedelta(days=29)
    igual = _expira_en(
        """
        insert into tmp_reporte_foto (id, foto_path) values (1, 'a/b.webp');
        update tmp_reporte_foto set id = 1, foto_path = 'a/b.webp';
        """
    )
    assert igual is not None and igual > timedelta(days=29, hours=23)


def test_removing_the_photo_clears_the_expiry() -> None:
    assert (
        _expira_en(
            """
            insert into tmp_reporte_foto (id, foto_path) values (1, 'a/b.webp');
            update tmp_reporte_foto set foto_path = null;
            """
        )
        is None
    )
