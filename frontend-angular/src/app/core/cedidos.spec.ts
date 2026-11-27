import { AsignacionHorario, Cesion, Ocupacion } from './modelos';
import { agruparReubicaciones, CedidoPorReubicacion, filasCedidos, marcarCedidos, textoDesplazada, textoFechasCedidas } from './cedidos';

const ocupacion = (extra: Partial<Ocupacion>): Ocupacion => ({
  clave: 'x', origen: 'clase', fecha: '2026-10-12', hora_inicio: '07:00:00', hora_fin: '09:00:00', ambiente_id: 1,
  docente_id: null, asignacion_id: null, asignacion_horario_id: 50, cesion_id: null, reserva_id: null, reserva_horario_id: null,
  reubicacion_id: null, carrera_id: null, titulo: 'Redes', detalle: 'Rojas Ana', color: '#123456', prioridad: 1, estado: 'normal', ...extra,
});

const cedido = (extra: Partial<CedidoPorReubicacion>): CedidoPorReubicacion => ({
  reubicacion_id: 1, asignacion_horario_id: 10, asignacion_id: 100, fecha: '2026-10-12', dia_semana: 1,
  hora_inicio: '07:00:00', hora_fin: '09:00:00', ambiente_id: 1, docente: 'Carrasco Alejandra', materia: 'Física',
  destino: 'D04', motivo: 'Defensa', reserva_id: null, viene_titulo: 'Redes', viene_detalle: 'Rojas Ana · algo', ...extra,
});

describe('ambientes cedidos', () => {
  it('describes who ceded the lab', () => {
    expect(textoDesplazada({ docente: 'Carrasco Alejandra', materia: '', destino: 'D04', suspendida: false })).toBe('Cedido por Carrasco Alejandra (→ D04)');
    expect(textoDesplazada({ docente: 'Carrasco Alejandra', materia: '', destino: null, suspendida: true })).toBe('Cedido por Carrasco Alejandra (clase suspendida)');
    expect(textoDesplazada({ docente: 'Carrasco Alejandra', materia: '', destino: null, suspendida: false })).toBe('Cedido por Carrasco Alejandra');
  });

  it('marks the class that takes a relocated slot as ceded and keeps other rows', () => {
    const [clase, otra, reserva] = marcarCedidos([
      ocupacion({}), ocupacion({ clave: 'y', ambiente_id: 2 }), ocupacion({ clave: 'z', origen: 'reserva', asignacion_horario_id: null }),
    ], [cedido({}), cedido({ reubicacion_id: 2, destino: null, docente: 'Paz Luis' })]);
    expect(clase.estado).toBe('cedida');
    expect(clase.desplazadas).toEqual([
      { docente: 'Carrasco Alejandra', materia: 'Física', destino: 'D04', suspendida: false },
      { docente: 'Paz Luis', materia: 'Física', destino: null, suspendida: true },
    ]);
    expect(otra.estado).toBe('normal');
    expect(otra.desplazadas).toBeUndefined();
    expect(reserva.estado).toBe('normal');
    expect(reserva.desplazadas?.length).toBe(2);
  });

  it('ignores the relocated class itself and slots that do not overlap', () => {
    const [propia, tarde] = marcarCedidos([
      ocupacion({ asignacion_horario_id: 10 }), ocupacion({ clave: 't', hora_inicio: '09:00:00', hora_fin: '11:00:00' }),
    ], [cedido({})]);
    expect(propia.desplazadas).toBeUndefined();
    expect(tarde.desplazadas).toBeUndefined();
  });

  it('reads who ceded from a cesión detail', () => {
    const [c] = marcarCedidos([ocupacion({ origen: 'cesion', estado: 'cedida', detalle: 'Rojas Ana · cedido por Carrasco Alejandra (se va a C-29)' })], []);
    expect(c.desplazadas).toEqual([{ docente: 'Carrasco Alejandra', materia: '', destino: 'C-29', suspendida: false }]);
  });

  it('groups the relocations of a class by horario and destination', () => {
    const horarios = [
      { id: 7, asignacion_id: 1, dia_semana: 3, hora_inicio: '09:00:00', hora_fin: '11:00:00', ambiente_id: 2,
        reubicaciones: [{ fecha: '2026-10-15', ambiente_destino_id: 5, aula_destino: null, motivo: 'Taller' }] },
      { id: 6, asignacion_id: 1, dia_semana: 1, hora_inicio: '07:00:00', hora_fin: '09:00:00', ambiente_id: 2,
        reubicaciones: [
          { fecha: '2026-10-19', ambiente_destino_id: null, aula_destino: 'D04', motivo: 'Defensa' },
          { fecha: '2026-10-12', ambiente_destino_id: null, aula_destino: 'D04', motivo: 'Defensa' },
          { fecha: '2026-10-05', ambiente_destino_id: null, aula_destino: null, motivo: 'Feria' },
        ] },
    ] as unknown as AsignacionHorario[];
    const grupos = agruparReubicaciones(horarios, (id) => `LAB-0${id}`, '2026-10-06');
    expect(grupos).toEqual([
      { dia: 1, horaInicio: '07:00:00', origenId: 2, destino: 'D04', fechas: ['2026-10-12', '2026-10-19'], motivo: 'Defensa' },
      { dia: 3, horaInicio: '09:00:00', origenId: 2, destino: 'LAB-05', fechas: ['2026-10-15'], motivo: 'Taller' },
    ]);
  });

  it('shortens long date lists', () => {
    expect(textoFechasCedidas(['2026-10-12', '2026-10-19'])).toBe('12/10, 19/10');
    expect(textoFechasCedidas(['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02'])).toBe('05/10 … 02/11 (5 días)');
  });

  it('lists cesiones and relocations in one shape, one row per relocated horario and destination', () => {
    const cesion = {
      id: 3, asignacion_horario_id: 9, docente_receptor_id: 4, carrera_receptor_id: null, materia_receptor: 'Cálculo',
      motivo: 'Cambio', aula_destino: null, lote: 'l', fechas: [{ fecha: '2026-10-20' }, { fecha: '2026-10-13' }],
      receptor: { nombres: 'Ana', apellidos: 'Rojas' },
      horario: { id: 9, asignacion_id: 2, dia_semana: 2, hora_inicio: '07:00:00', hora_fin: '09:00:00', ambiente_id: 1,
        asignacion: { id: 2, docente: { nombres: 'Luis', apellidos: 'Paz' }, materia: { nombre: 'Física' } } },
    } as unknown as Cesion;
    const filas = filasCedidos([cesion], [cedido({}), cedido({ reubicacion_id: 2, fecha: '2026-10-19' })]);
    expect(filas.map((f) => [f.clave, f.seVa, f.viene, f.fechas, f.aula, f.asignacionId])).toEqual([
      ['S-3', 'Paz Luis', 'Rojas Ana', ['2026-10-13', '2026-10-20'], null, 2],
      ['R-10|D04|Redes|Rojas Ana · algo', 'Carrasco Alejandra', 'Rojas Ana', ['2026-10-12', '2026-10-19'], 'D04', 100],
    ]);
    expect(filas[1].cesion).toBeNull();
    expect(filas[1].vieneMateria).toBe('Redes');
  });
});
