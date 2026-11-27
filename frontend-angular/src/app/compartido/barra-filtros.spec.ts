import { repartirAcciones } from './acciones-fila';
import { chipsActivos, CLAVE_BUSQUEDA, FiltroBarra, filtroActivo, opcionesConTodos, textoValor } from './barra-filtros';

const tipo = (valor: FiltroBarra['valor'], extra: Partial<FiltroBarra> = {}): FiltroBarra => ({
  clave: 'tipo',
  etiqueta: 'Tipo',
  valor,
  opciones: [
    { valor: 'licencia', texto: 'Licencia' },
    { valor: 'contrato', texto: 'Contrato' },
  ],
  ...extra,
});

describe('barra de filtros', () => {
  it('treats null and empty text as "no filter" by default', () => {
    expect(filtroActivo(tipo(null))).toBe(false);
    expect(filtroActivo(tipo(''))).toBe(false);
    expect(filtroActivo(tipo('licencia'))).toBe(true);
  });

  it('honours a custom "all" value', () => {
    const f = tipo('todas', { todos: 'todas', textoTodos: 'Todas' });
    expect(filtroActivo(f)).toBe(false);
    expect(textoValor(f)).toBe('Todas');
    expect(filtroActivo({ ...f, valor: null })).toBe(true);
  });

  it('shows the option text of the current value', () => {
    expect(textoValor(tipo(null))).toBe('Todos');
    expect(textoValor(tipo('contrato'))).toBe('Contrato');
    expect(textoValor(tipo('otro'))).toBe('otro');
  });

  it('puts the "all" option first without repeating it', () => {
    const f = tipo(null, { opciones: [{ valor: null, texto: 'Todos' }, { valor: 'licencia', texto: 'Licencia' }] });
    expect(opcionesConTodos(f).map((o) => o.texto)).toEqual(['Todos', 'Licencia']);
  });

  it('builds chips in order: search, filters, toggles, extra', () => {
    const chips = chipsActivos(
      '  ssl ',
      [tipo('licencia'), { ...tipo(null), clave: 'otro' }],
      [{ clave: 'arch', etiqueta: 'Archivados', activo: true, chip: 'Con archivados' }, { clave: 'x', etiqueta: 'X', activo: false }],
      [{ clave: 'desde', texto: 'Desde: 01/10/2026' }],
    );
    expect(chips).toEqual([
      { clave: CLAVE_BUSQUEDA, texto: '“ssl”' },
      { clave: 'tipo', texto: 'Tipo: Licencia' },
      { clave: 'arch', texto: 'Con archivados' },
      { clave: 'desde', texto: 'Desde: 01/10/2026' },
    ]);
  });

  it('has no chips without filters', () => {
    expect(chipsActivos('   ', [tipo(null)], [{ clave: 'a', etiqueta: 'A', activo: false }])).toEqual([]);
  });
});

describe('acciones de fila', () => {
  it('keeps the first visible action on the row and the rest in the menu', () => {
    const r = repartirAcciones([
      { clave: 'renovar', texto: 'Renovar', oculta: true },
      { clave: 'editar', texto: 'Editar' },
      { clave: 'archivar', texto: 'Archivar' },
    ]);
    expect(r.principal?.clave).toBe('editar');
    expect(r.menu.map((a) => a.clave)).toEqual(['archivar']);
  });

  it('returns nothing when every action is hidden', () => {
    expect(repartirAcciones([{ clave: 'a', texto: 'A', oculta: true }])).toEqual({ principal: null, menu: [] });
  });
});
