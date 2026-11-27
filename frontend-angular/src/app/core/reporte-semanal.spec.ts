import { Injector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from './api.service';
import { puedeReporteSemanal } from './permisos';
import {
  errorRango, MAX_DIAS_RANGO, moverSemana, nombrePdfReporte, nombrePdfSemana, parametrosReporte, rangoSemana, semanaIso,
} from './reporte-semanal';
import { ReporteSemanalService } from './reporte-semanal.service';

describe('reporte semanal (pure rules)', () => {
  it('names the ISO week of a date (Monday-based, week 1 holds the first Thursday)', () => {
    expect(semanaIso('2026-10-14')).toBe('2026-W42');
    expect(semanaIso('2026-10-12')).toBe('2026-W42');
    expect(semanaIso('2026-10-18')).toBe('2026-W42');
    expect(semanaIso('2019-03-04')).toBe('2019-W10');
    // 2021-01-03 (Sunday) still belongs to the last week of 2020
    expect(semanaIso('2021-01-03')).toBe('2020-W53');
    // 2024-12-30 (Monday) is already week 1 of 2025
    expect(semanaIso('2024-12-30')).toBe('2025-W01');
  });

  it('gives the Monday-Sunday range of a week', () => {
    expect(rangoSemana('2026-W42')).toEqual({ desde: '2026-10-12', hasta: '2026-10-18' });
    expect(rangoSemana('2025-W01')).toEqual({ desde: '2024-12-30', hasta: '2025-01-05' });
  });

  it('moves between weeks across year boundaries', () => {
    expect(moverSemana('2026-W42', -1)).toBe('2026-W41');
    expect(moverSemana('2020-W53', 1)).toBe('2021-W01');
    expect(moverSemana('2025-W01', -1)).toBe('2024-W52');
  });

  it('names the PDF like the API', () => {
    expect(nombrePdfSemana('2026-W42')).toBe('reporte-semanal-2026-W42.pdf');
  });

  it('mirrors the API guard: horario_academico editar or the Jefe role', () => {
    expect(puedeReporteSemanal({ horario_academico: 'editar' }, false)).toBe(true);
    expect(puedeReporteSemanal({ horario_academico: 'ver' }, false)).toBe(false);
    expect(puedeReporteSemanal({}, true)).toBe(true);
    expect(puedeReporteSemanal(null, false)).toBe(false);
  });
});

describe('reporte semanal: week or custom range', () => {
  it('sends the ISO week, or desde + hasta, like the API takes them', () => {
    expect(parametrosReporte({ modo: 'semana', semana: '2026-W42' })).toEqual({ semana: '2026-W42' });
    expect(parametrosReporte({ modo: 'rango', desde: '2026-10-01', hasta: '2026-10-20' })).toEqual({ desde: '2026-10-01', hasta: '2026-10-20' });
  });

  it('checks a custom range with the API rules (both dates, ordered, at most 31 days)', () => {
    expect(errorRango('2026-10-01', '2026-10-31')).toBe('');
    expect(errorRango('2026-10-01', '2026-10-01')).toBe('');
    expect(errorRango('', '2026-10-01')).toBe('Indica las dos fechas del rango.');
    expect(errorRango('2026-10-10', '2026-10-01')).toBe('La fecha final no puede ser anterior a la inicial.');
    expect(errorRango('2026-10-01', '2026-11-01')).toBe(`El rango puede tener como máximo ${MAX_DIAS_RANGO} días.`);
  });

  it('names the PDF after the week or the range', () => {
    expect(nombrePdfReporte({ modo: 'semana', semana: '2026-W42' })).toBe('reporte-semanal-2026-W42.pdf');
    expect(nombrePdfReporte({ modo: 'rango', desde: '2026-10-01', hasta: '2026-10-20' })).toBe('reporte-2026-10-01_2026-10-20.pdf');
  });
});

describe('ReporteSemanalService', () => {
  function servicio(api: Record<string, unknown>) {
    return Injector.create({
      providers: [{ provide: ApiService, useValue: api }, ReporteSemanalService],
      parent: TestBed.inject(Injector),
    }).get(ReporteSemanalService);
  }

  it('reads the JSON report and the PDF with the same selection', async () => {
    const get = vi.fn().mockResolvedValue({ semana: '2026-W40' });
    const getBlob = vi.fn().mockResolvedValue(new Blob());
    const s = servicio({ get, getBlob });
    const rango = { modo: 'rango', desde: '2026-10-01', hasta: '2026-10-20' } as const;
    await s.datos(rango);
    await s.pdf(rango);
    expect(get).toHaveBeenCalledWith('/reportes/semanal', { desde: '2026-10-01', hasta: '2026-10-20' });
    expect(getBlob).toHaveBeenCalledWith('/reportes/semanal.pdf', { desde: '2026-10-01', hasta: '2026-10-20' });
    await s.pdf({ modo: 'semana', semana: '2026-W42' });
    expect(getBlob).toHaveBeenLastCalledWith('/reportes/semanal.pdf', { semana: '2026-W42' });
  });
});
