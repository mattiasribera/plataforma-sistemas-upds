import { CABECERA_CSV_COMPETENCIA, FilaRanking, filasCsvCompetencia, topeTickets, totalTickets, ultimoDelRanking } from './competencia';

const fila = (nombre: string, tickets: number, por_tipo: Partial<Record<string, number>> = {}): FilaRanking =>
  ({ id: nombre, nombre, tickets, registrados: tickets, colaboraciones: 0, por_tipo, cierres: 2, retrasos: 1 });

describe('competencia', () => {
  it('computes the bar top, the total and who came last', () => {
    const r = [fila('Ana', 7), fila('Luis', 3), fila('Eva', 0)];
    expect(topeTickets(r)).toBe(7);
    expect(topeTickets([])).toBe(1);
    expect(totalTickets(r)).toBe(10);
    expect(ultimoDelRanking(r)?.nombre).toBe('Eva');
    expect(ultimoDelRanking([fila('Ana', 7)])).toBeNull();
  });

  it('exports every tipo column, missing ones as 0', () => {
    expect(CABECERA_CSV_COMPETENCIA.length).toBe(14);
    expect(filasCsvCompetencia([fila('Ana', 2, { apertura_lab: 1, docente: 1 })])).toEqual([
      [1, 'Ana', 2, 2, 0, 0, 0, 0, 1, 0, 1, 0, 2, 1],
    ]);
  });
});
