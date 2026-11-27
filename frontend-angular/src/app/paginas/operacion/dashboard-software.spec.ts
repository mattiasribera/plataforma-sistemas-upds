import { describe, expect, it } from 'vitest';
import { DashboardSoftware, filasDocentes, graficoLabs, graficoProgramas, kpisSoftware, sinMovimientos } from './dashboard-software';

const DATOS: DashboardSoftware = {
  kpis: {
    pedidos: 2, instalaciones: 3, actualizaciones: 1, desinstalaciones: 1, programas_distintos: 3,
    preventivos: 2, pcs_preventivo: 2, correctivos: 2, reparadas: 1,
  },
  por_software: [
    { id: 1, nombre: 'SPSS', tipo: 'programa', licencia: 'paga', pedidos: 1, instalar: 1, actualizar: 1, desinstalar: 0, labs: ['LAB-01', 'LAB-02'] },
    { id: 3, nombre: 'Ubuntu', tipo: 'iso', licencia: 'gratuita', pedidos: 0, instalar: 0, actualizar: 0, desinstalar: 1, labs: ['LAB-02'] },
  ],
  por_lab: [{ codigo: 'LAB-01', color: '#2563eb', instalar: 3, actualizar: 0, desinstalar: 0, pedidos: 2 }],
  docentes: [{ nombre: 'Pérez Ana', pedidos: 2 }],
};

describe('Software dashboard mapping', () => {
  it('KPI tiles in order with Spanish labels', () => {
    expect(kpisSoftware(DATOS).map((k) => [k.etiqueta, k.valor])).toEqual([
      ['Instalaciones', 3], ['Actualizaciones', 1], ['Desinstalaciones', 1], ['Pedidos de docentes', 2], ['Programas distintos', 3],
      ['Preventivos', 2], ['Correctivos', 2],
    ]);
    expect(kpisSoftware(DATOS)[5].nota).toBe('2 PCs');
    expect(kpisSoftware(DATOS)[6].nota).toBe('1 reparada');
  });

  it('top programs as stacked horizontal bars, ISO images marked', () => {
    const g = graficoProgramas(DATOS);
    expect(g.filas).toBe(2);
    expect(g.tabla.filas.map((f) => f[0])).toEqual(['SPSS', 'Ubuntu (ISO)']);
    expect(g.tabla.columnas).toEqual(['Programa', 'Instalar', 'Actualizar', 'Desinstalar', 'Pedidos']);
    expect(g.tabla.filas[0].slice(1)).toEqual(['1', '1', '0', '1']);
  });

  it('per lab and top docentes', () => {
    expect(graficoLabs(DATOS).tabla.filas).toEqual([['LAB-01', '3', '0', '0', '2']]);
    expect(filasDocentes(DATOS)).toEqual([{ etiqueta: 'Pérez Ana', valor: 2 }]);
  });

  it('empty when no program moved in the period', () => {
    expect(sinMovimientos(DATOS)).toBe(false);
    expect(sinMovimientos({ ...DATOS, por_software: [] })).toBe(true);
  });
});
