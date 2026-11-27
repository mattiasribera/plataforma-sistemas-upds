import { describe, expect, it } from 'vitest';
import type { PlanMantenimiento } from '../../core/mantenimiento.service';
import {
  BorradorPlan, borradorNuevo, borradorDe, datosPlan, ESTILOS_SEMAFORO, resumenSemaforo, textoEstado, textoFrecuencia, validarPlan,
} from './mantenimiento';

const plan = (cambios: Partial<PlanMantenimiento> = {}): PlanMantenimiento => ({
  id: 1, objetivo: 'laboratorio', ambiente_id: 3, ambiente_codigo: 'LAB-03', activo_id: null, activo_codigo: null,
  titulo: 'Limpieza', descripcion: null, frecuencia_dias: 30, activo: true, ultimo_en: null, proximo: '2026-11-13',
  dias_restantes: 30, dias_desde: null, semaforo: 'verde', creado_por: 14, creado_por_nombre: 'Ana', created_at: '2026-10-14T12:00:00Z',
  updated_at: '2026-10-14T12:00:00Z', total_registros: 0, ...cambios,
});

describe('textoEstado', () => {
  it('says how long ago it was done and when it is due', () => {
    expect(textoEstado(plan({ dias_desde: 0, dias_restantes: 7 }))).toBe('Último hace 0 días · Próximo en 7 días');
    expect(textoEstado(plan({ dias_desde: 1, dias_restantes: 1 }))).toBe('Último hace 1 día · Próximo en 1 día');
  });

  it('a plan never done, due today or overdue', () => {
    expect(textoEstado(plan({ dias_restantes: 30 }))).toBe('Sin registros · Próximo en 30 días');
    expect(textoEstado(plan({ dias_desde: 7, dias_restantes: 0 }))).toBe('Último hace 7 días · Toca hoy');
    expect(textoEstado(plan({ dias_desde: 10, dias_restantes: -3 }))).toBe('Último hace 10 días · Vencido hace 3 días');
  });

  it('a paused plan says so instead of the due date', () => {
    expect(textoEstado(plan({ activo: false, dias_desde: 2 }))).toBe('Último hace 2 días · Pausado');
  });
});

describe('semáforo', () => {
  it('maps each color to a status tone', () => {
    expect(ESTILOS_SEMAFORO.verde.tono).toBe('exito');
    expect(ESTILOS_SEMAFORO.amarillo.tono).toBe('aviso');
    expect(ESTILOS_SEMAFORO.rojo.tono).toBe('error');
  });

  it('counts only running plans per color', () => {
    const planes = [plan({ semaforo: 'rojo' }), plan({ semaforo: 'rojo' }), plan({ semaforo: 'amarillo' }), plan({ semaforo: 'rojo', activo: false })];
    expect(resumenSemaforo(planes)).toEqual({ rojo: 2, amarillo: 1, verde: 0 });
  });

  it('frequency text', () => {
    expect(textoFrecuencia(1)).toBe('Cada día');
    expect(textoFrecuencia(7)).toBe('Cada 7 días');
  });
});

describe('plan form', () => {
  it('builds the payload with only the target of its objetivo', () => {
    const b: BorradorPlan = { ...borradorNuevo('activo'), activo_id: 9, ambiente_id: 3, titulo: '  Tóner  ', descripcion: '  ', frecuencia_dias: 90 };
    expect(datosPlan(b)).toEqual({
      objetivo: 'activo', ambiente_id: null, activo_id: 9, titulo: 'Tóner', descripcion: null, frecuencia_dias: 90, activo: true,
    });
  });

  it('validates title, frequency and target in Spanish', () => {
    const b = borradorNuevo('laboratorio');
    expect(validarPlan({ ...b, ambiente_id: 3, titulo: 'x' })).toBe('El título debe tener entre 2 y 120 caracteres.');
    expect(validarPlan({ ...b, titulo: 'Limpieza' })).toBe('Elige el laboratorio.');
    expect(validarPlan({ ...borradorNuevo('activo'), titulo: 'Limpieza' })).toBe('Elige el activo.');
    expect(validarPlan({ ...b, ambiente_id: 3, titulo: 'Limpieza', frecuencia_dias: 0 })).toBe('La frecuencia va de 1 a 730 días.');
    expect(validarPlan({ ...b, ambiente_id: 3, titulo: 'Limpieza', frecuencia_dias: 731 })).toBe('La frecuencia va de 1 a 730 días.');
    expect(validarPlan({ ...b, ambiente_id: 3, titulo: 'Limpieza' })).toBeNull();
  });

  it('copies an existing plan for editing', () => {
    expect(borradorDe(plan({ descripcion: 'Polvo' }))).toEqual({
      id: 1, objetivo: 'laboratorio', ambiente_id: 3, activo_id: null, titulo: 'Limpieza', descripcion: 'Polvo', frecuencia_dias: 30, activo: true,
    });
  });
});
