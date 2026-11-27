import { DashboardSoporte } from '../../core/panel-soporte.service';
import {
  cambioNodo, cantidadMeses, listaAreas, porDiaSemana, porSemana, categoriaCorta, filasEquipo, hallazgos, nombreCorto, ordenarEquipo, periodoDashboard, semanasCalendario,
  serieDiaria, sumarMeses, totalHasta, variacion,
} from './dashboard-soporte-calculos';

const HOY = '2026-11-16';

function tablero(parcial: Partial<DashboardSoporte['charts']> = {}, ficha: Partial<DashboardSoporte['ficha']> = {}): DashboardSoporte {
  const serie = { labels: [], values: [] };
  return {
    charts: {
      total: 0, fuera_de_turno: 0,
      arbol_conteos: { padres: [], grupos: [], areas: [] },
      calendario: { inicio: null, fin: null, datos: [], max: 0 },
      sankey: { nodos: [], links: [] }, scatter: { datos: [] }, radar: { ejes: [], tecnicos: [] },
      categoria: serie, categoria_mes: { categorias: [], meses: [], celdas: [], max: 0 },
      rendimiento: serie, colaboraciones: serie, evolucion: serie, medio: serie, tipo_solicitante: serie, top_areas: [],
      ...parcial,
    } as DashboardSoporte['charts'],
    ficha: {
      casos: 0, nombre_padre: null, fuera: 0, fuera_pct: 0, promedio_mes: 0, meses_activos: 0, pico: null, pico_total: 0,
      valle: null, valle_total: 0, dominante: null, dominante_pct: 0, top3_pct: 0, pct_padre: null, delta_padre: null, ...ficha,
    },
  };
}

describe('dashboard de Soporte: períodos', () => {
  it('suma meses cruzando el año', () => {
    expect(sumarMeses('2026-01', -1)).toBe('2025-12');
    expect(sumarMeses('2026-11', 2)).toBe('2027-01');
    expect(cantidadMeses({ desde: '2025-11', hasta: '2026-02' })).toBe(4);
  });

  it('Este mes se compara con los mismos días del mes anterior', () => {
    const p = periodoDashboard('este_mes', HOY);
    expect(p.actual).toEqual({ desde: '2026-11', hasta: '2026-11' });
    expect(p.anterior).toEqual({ desde: '2026-10', hasta: '2026-10' });
    expect(p.corteAnterior).toBe('2026-10-16');
    expect(p.etiqueta).toBe('del 1 al 16 de noviembre');
    expect(p.etiquetaAnterior).toBe('los mismos días de octubre');
  });

  it('Mes pasado está cerrado: sin corte', () => {
    const p = periodoDashboard('mes_pasado', HOY);
    expect(p.actual.desde).toBe('2026-10');
    expect(p.anterior.desde).toBe('2026-09');
    expect(p.corteAnterior).toBeNull();
    expect(p.etiqueta).toBe('octubre 2026');
  });

  it('Este año se compara con el mismo período del año pasado', () => {
    const p = periodoDashboard('este_anio', HOY);
    expect(p.actual).toEqual({ desde: '2026-01', hasta: '2026-11' });
    expect(p.anterior).toEqual({ desde: '2025-01', hasta: '2025-11' });
    expect(p.corteAnterior).toBe('2025-11-16');
  });

  it('Personalizado se compara con los meses justo antes', () => {
    const p = periodoDashboard('personalizado', HOY, { desde: '2026-03', hasta: '2026-05' });
    expect(p.anterior).toEqual({ desde: '2025-12', hasta: '2026-02' });
    expect(p.etiqueta).toBe('mar – may 2026');
  });

  it('el corte no se pasa del fin de un mes más corto', () => {
    expect(periodoDashboard('este_mes', '2026-03-31').corteAnterior).toBe('2026-02-28');
  });
});

describe('dashboard de Soporte: números', () => {
  it('cuenta el período anterior hasta el corte', () => {
    const datos: [string, number][] = [['2026-10-01', 5], ['2026-10-16', 3], ['2026-10-20', 9]];
    expect(totalHasta(datos, '2026-10-16')).toBe(8);
    expect(totalHasta(datos, null)).toBe(17);
  });

  it('variación en %, sin base es null', () => {
    expect(variacion(112, 100)).toBe(12);
    expect(variacion(5, 0)).toBeNull();
  });

  it('nombres cortos', () => {
    expect(categoriaCorta('Redes/Conectividad')).toBe('Redes');
    expect(nombreCorto('Diego Vargas Rojas')).toBe('Diego V.');
  });
});

describe('dashboard de Soporte: hallazgos', () => {
  const p = periodoDashboard('este_mes', HOY);

  it('día pico frente al promedio del mismo día de la semana, con su fecha para abrirlo', () => {
    // Tuesdays 3 and 10 (8 vs 20) plus other days
    const datos: [string, number][] = [['2026-11-02', 6], ['2026-11-03', 8], ['2026-11-04', 7], ['2026-11-05', 6], ['2026-11-10', 20], ['2026-11-12', 5]];
    const d = tablero({ total: 52, calendario: { inicio: '2026-11-02', fin: '2026-11-12', datos, max: 20 } });
    const h = hallazgos(d, null, p, HOY).find((x) => x.clave === 'dia')!;
    expect(h.partes.map((x) => x.texto).join('')).toBe('El martes 10 de noviembre fue el día más cargado: 20 atenciones, más del doble de un martes normal.');
    expect(h.fecha).toBe('2026-11-10');
  });

  it('área que creció en su parte del total', () => {
    const d = tablero({ total: 100, top_areas: [{ area: 'Biblioteca', total: 30 }, { area: 'Rectorado', total: 20 }] });
    const ant = tablero({ total: 100, top_areas: [{ area: 'Biblioteca', total: 28 }, { area: 'Rectorado', total: 8 }] });
    const h = hallazgos(d, ant, p, HOY).find((x) => x.clave === 'area')!;
    expect(h.partes.map((x) => x.texto).join('')).toBe('Del 1 al 16 de noviembre, Rectorado pidió el 20% de las atenciones; en octubre era el 8%.');
  });

  it('sin crecimiento: el área que más pide', () => {
    const d = tablero({ total: 50, top_areas: [{ area: 'Medicina', total: 10 }] });
    expect(hallazgos(d, null, p, HOY).find((x) => x.clave === 'area')!.partes.map((x) => x.texto).join('')).toBe('Del 1 al 16 de noviembre, Medicina fue el área que más pidió: 20% de las atenciones.');
  });

  it('técnico con mucho fuera de turno', () => {
    const d = tablero({ total: 100, fuera_de_turno: 18, scatter: { datos: [[40, 5, 'Ana Rojas', 12.5], [30, 10, 'Diego Vargas', 33.3]] } });
    const h = hallazgos(d, null, p, HOY).find((x) => x.clave === 'tecnico')!;
    expect(h.partes.map((x) => x.texto).join('')).toBe('Del 1 al 16 de noviembre, Diego V. hizo el 33% de sus atenciones fuera de turno (el equipo, 18%).');
    expect(h.destino).toBe('equipo');
  });
});

describe('dashboard de Soporte: equipo y calendario', () => {
  const d = tablero({
    radar: { ejes: ['Redes', 'Impresión'], tecnicos: [{ id: 1, nombre: 'Ana', valores: [2, 5], total: 7 }, { id: 2, nombre: 'Bruno', valores: [9, 0], total: 9 }] },
    scatter: { datos: [[7, 1, 'Ana', 14.3], [9, 4, 'Bruno', 44.4]] },
    colaboraciones: { labels: ['Ana'], values: [3] },
  });

  it('una fila por técnico con su categoría principal', () => {
    expect(filasEquipo(d)).toEqual([
      { id: 1, nombre: 'Ana', atenciones: 7, fuera: 1, pctFuera: 14.3, colaboraciones: 3, categoriaTop: 'Impresión' },
      { id: 2, nombre: 'Bruno', atenciones: 9, fuera: 4, pctFuera: 44.4, colaboraciones: 0, categoriaTop: 'Redes' },
    ]);
  });

  it('ordena por cualquier columna', () => {
    const filas = filasEquipo(d);
    expect(ordenarEquipo(filas, 'atenciones').map((f) => f.nombre)).toEqual(['Bruno', 'Ana']);
    expect(ordenarEquipo(filas, 'colaboraciones').map((f) => f.nombre)).toEqual(['Ana', 'Bruno']);
    expect(ordenarEquipo(filas, 'nombre').map((f) => f.nombre)).toEqual(['Ana', 'Bruno']);
  });

  it('semanas de lunes a domingo que cubren el mes', () => {
    const semanas = semanasCalendario({ desde: '2026-11', hasta: '2026-11' }, [['2026-11-10', 4]], HOY);
    expect(semanas.length).toBe(6);
    expect(semanas.every((s) => s.length === 7)).toBe(true);
    expect(semanas[0][0]).toMatchObject({ fecha: '2026-10-26', fuera: true, valor: null });
    const dia10 = semanas.flat().find((c) => c.fecha === '2026-11-10')!;
    expect(dia10.valor).toBe(4);
    expect(semanas.flat().find((c) => c.fecha === '2026-11-11')!.valor).toBe(0);
    expect(semanas.flat().find((c) => c.fecha === '2026-11-17')!).toMatchObject({ futuro: true, valor: null });
    expect(semanas.flat().find((c) => c.hoy)!.fecha).toBe(HOY);
  });

  it('serie diaria hasta hoy', () => {
    expect(serieDiaria({ desde: '2026-11', hasta: '2026-11' }, [['2026-11-02', 3]], '2026-11-03')).toEqual([0, 3, 0]);
  });
});

describe('dashboard de Soporte: áreas', () => {
  const actual = tablero({
    arbol_conteos: {
      padres: [{ id: 1, nombre: 'Administrativos', total: 10, padre_id: null, grupo_id: null }],
      grupos: [{ id: 5, nombre: 'Sistemas', total: 8, padre_id: 1, grupo_id: null }],
      areas: [
        { id: 7, nombre: 'Soporte', total: 3, padre_id: 1, grupo_id: 5 },
        { id: 8, nombre: 'Redes', total: 5, padre_id: 1, grupo_id: 5 },
        { id: 9, nombre: 'Caja', total: 2, padre_id: 1, grupo_id: null },
        { id: 10, nombre: 'Vacía', total: 0, padre_id: 1, grupo_id: 5 },
      ],
    },
  });

  it('lista las áreas con su ruta, de mayor a menor y sin vacías', () => {
    expect(listaAreas(actual, null)).toEqual([
      { id: 8, nombre: 'Redes', ruta: 'Administrativos › Sistemas', total: 5, antes: null },
      { id: 7, nombre: 'Soporte', ruta: 'Administrativos › Sistemas', total: 3, antes: null },
      { id: 9, nombre: 'Caja', ruta: 'Administrativos', total: 2, antes: null },
    ]);
  });

  it('trae lo del período anterior (0 si no pidió)', () => {
    const ant = tablero({ arbol_conteos: { padres: [], grupos: [], areas: [{ id: 8, nombre: 'Redes', total: 4, padre_id: 1, grupo_id: 5 }] } });
    expect(listaAreas(actual, ant).map((a) => a.antes)).toEqual([4, 0, 0]);
  });

  it('cambio: sube, baja, igual dentro del 10% y nuevo', () => {
    expect(cambioNodo({ total: 12, antes: 10 })).toEqual({ texto: '↑ 20%', sentido: 'sube' });
    expect(cambioNodo({ total: 5, antes: 10 })).toEqual({ texto: '↓ 50%', sentido: 'baja' });
    expect(cambioNodo({ total: 10, antes: 10 })).toEqual({ texto: 'igual', sentido: 'igual' });
    expect(cambioNodo({ total: 3, antes: 0 })).toEqual({ texto: 'nuevo', sentido: 'sube' });
    expect(cambioNodo({ total: 3, antes: null })).toBeNull();
  });

  it('cuenta por día de la semana y por semana', () => {
    // 2026-10-12 Monday, 13 Tuesday, 19 Monday, 18 Sunday
    const datos: [string, number][] = [['2026-10-12', 2], ['2026-10-13', 3], ['2026-10-19', 4], ['2026-10-18', 1]];
    expect(porDiaSemana(datos).map((d) => d.total)).toEqual([6, 3, 0, 0, 0, 0, 1]);
    expect(porDiaSemana([['2026-10-12', 2]]).length).toBe(6);
    expect(porSemana(datos)).toEqual([{ desde: '2026-10-12', total: 6 }, { desde: '2026-10-19', total: 4 }]);
  });
});
