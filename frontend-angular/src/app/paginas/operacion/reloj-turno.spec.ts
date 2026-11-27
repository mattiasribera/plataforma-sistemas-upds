import { describe, expect, it } from 'vitest';
import type { BloqueLab } from '../../core/mi-turno.service';
import type { Ocupacion } from '../../core/modelos';
import { duracion, eventosDelTurno, faseTurno, fraccionTurno, horasMinutos, minutoDe, minutoEnTurno, proximoEvento } from './reloj-turno';

const TARDE = { inicio: '14:00:00', fin: '18:00' };
const m = (hhmm: string) => minutoDe(hhmm);

describe('shift clock math', () => {
  it('reads minutes from HH:MM and HH:MM:SS', () => {
    expect(m('14:00:00')).toBe(840);
    expect(m('07:30')).toBe(450);
  });

  it('computes the length, also across midnight', () => {
    expect(duracion(TARDE)).toBe(240);
    expect(duracion({ inicio: '22:00', fin: '02:00' })).toBe(240);
  });

  it('progress is clamped to 0..1', () => {
    expect(fraccionTurno(TARDE, m('13:00'))).toBe(0);
    expect(fraccionTurno(TARDE, m('14:00'))).toBe(0);
    expect(fraccionTurno(TARDE, m('15:00'))).toBe(0.25);
    expect(fraccionTurno(TARDE, m('18:00'))).toBe(1);
    expect(fraccionTurno(TARDE, m('20:00'))).toBe(1);
  });

  it('phase is before, during or after the shift (end excluded)', () => {
    expect(faseTurno(TARDE, m('13:59'))).toBe('antes');
    expect(faseTurno(TARDE, m('14:00'))).toBe('en_curso');
    expect(faseTurno(TARDE, m('17:59'))).toBe('en_curso');
    expect(faseTurno(TARDE, m('18:00'))).toBe('despues');
    expect(faseTurno({ inicio: '22:00', fin: '02:00' }, m('23:30'))).toBe('en_curso');
  });

  describe('a shift across midnight', () => {
    const NOCHE = { inicio: '22:00', fin: '02:00' };

    it('is still running after midnight', () => {
      expect(faseTurno(NOCHE, m('00:30'))).toBe('en_curso');
      expect(fraccionTurno(NOCHE, m('00:30'))).toBe(0.625);
      expect(faseTurno(NOCHE, m('01:59'))).toBe('en_curso');
    });

    it('has not started before its start in the evening', () => {
      expect(faseTurno(NOCHE, m('21:00'))).toBe('antes');
      expect(fraccionTurno(NOCHE, m('21:00'))).toBe(0);
      expect(faseTurno(NOCHE, m('13:00'))).toBe('antes');
    });

    it('is over after its end in the morning', () => {
      expect(faseTurno(NOCHE, m('02:00'))).toBe('despues');
      expect(fraccionTurno(NOCHE, m('02:30'))).toBe(1);
      expect(faseTurno(NOCHE, m('11:00'))).toBe('despues');
    });

    it('puts minutes after midnight on the shift axis (next day), others unchanged', () => {
      expect(minutoEnTurno(NOCHE, m('00:30'))).toBe(m('24:30'));
      expect(minutoEnTurno(NOCHE, m('23:00'))).toBe(m('23:00'));
      expect(minutoEnTurno(NOCHE, m('21:00'))).toBe(m('21:00'));
      expect(minutoEnTurno(TARDE, m('01:00'))).toBe(m('01:00'));
    });
  });

  it('splits minutes into hours and minutes (never negative)', () => {
    expect(horasMinutos(257)).toEqual({ h: 4, min: 17 });
    expect(horasMinutos(-5)).toEqual({ h: 0, min: 0 });
    expect(horasMinutos(59.6)).toEqual({ h: 1, min: 0 });
  });
});

describe('eventosDelTurno', () => {
  const lab = (id: number, codigo: string, extra: Partial<BloqueLab> = {}) =>
    ({ id, codigo, apertura: null, cierre_lab: null, clase_actual: null, proxima_clase: null, ...extra }) as unknown as BloqueLab;
  const clase = (ambiente_id: number, hora_inicio: string, hora_fin: string, titulo: string) =>
    ({ ambiente_id, hora_inicio, hora_fin, titulo }) as unknown as Ocupacion;

  it('lists done marks, classes inside the shift and the pending cierre, in order', () => {
    const labs = [lab(1, 'LAB-01', { apertura: { hora: '14:05' } } as never), lab(2, 'LAB-02')];
    const ocupaciones = [
      clase(1, '15:00:00', '16:30:00', 'Redes'),
      clase(2, '15:00:00', '17:00:00', 'Bases'),
      clase(3, '15:00:00', '16:00:00', 'Otro lab'), // not one of the user's labs
      clase(1, '10:00:00', '12:00:00', 'Mañana'), // outside the shift
    ];
    const eventos = eventosDelTurno(labs, ocupaciones, TARDE, { enviado: false, pendiente: true });
    expect(eventos.map((e) => [e.hora, e.texto, e.hecho])).toEqual([
      ['14:05', 'Apertura de LAB-01', true],
      ['15:00', 'Empiezan 2 clases', false],
      ['16:30', 'Termina Redes en LAB-01', false],
      ['17:00', 'Termina Bases en LAB-02', false],
      ['18:00', 'Cierre de turno', false],
    ]);
    expect(eventos[1].detalle).toBe('LAB-01, LAB-02');
  });

  it('omits the cierre once sent and picks the next pending event', () => {
    const ocupaciones = [clase(1, '15:00', '16:00', 'Redes')];
    const eventos = eventosDelTurno([lab(1, 'LAB-01')], ocupaciones, TARDE, { enviado: true, pendiente: true });
    expect(eventos.map((e) => e.texto)).toEqual(['Empieza Redes en LAB-01', 'Termina Redes en LAB-01']);
    expect(proximoEvento(eventos, m('14:30'))?.texto).toBe('Empieza Redes en LAB-01');
    expect(proximoEvento(eventos, m('15:00'))?.texto).toBe('Termina Redes en LAB-01');
    expect(proximoEvento(eventos, m('16:00'))).toBeNull();
  });

  it('keeps classes after midnight inside a shift that crosses it', () => {
    const NOCHE = { inicio: '22:00', fin: '02:00' };
    const ocupaciones = [clase(1, '23:00', '00:30', 'Redes'), clase(1, '03:00', '04:00', 'Tarde')];
    const eventos = eventosDelTurno([lab(1, 'LAB-01')], ocupaciones, NOCHE, { enviado: false, pendiente: true });
    expect(eventos.map((e) => [e.hora, e.texto])).toEqual([
      ['23:00', 'Empieza Redes en LAB-01'],
      ['00:30', 'Termina Redes en LAB-01'],
      ['02:00', 'Cierre de turno'],
    ]);
    expect(proximoEvento(eventos, minutoEnTurno(NOCHE, m('00:10')))?.texto).toBe('Termina Redes en LAB-01');
  });
});
