import { describe, expect, it } from 'vitest';
import type { TipoAviso } from '../../core/avisos.service';
import { destinoAviso, ICONO_AVISO } from './campana-avisos.component';

describe('bell icons', () => {
  it('has an icon for every aviso tipo the database writes', () => {
    const tipos: TipoAviso[] = [
      'atencion_urgente', 'solicitud_baja', 'cierre_pendiente', 'vencimiento', 'escalado_soporte', 'devuelto_lab',
      'suplencia_solicitada', 'suplencia_resuelta', 'stock_bajo', 'lab_sin_apertura', 'mantenimiento_vencido',
      'cuenta_en_espera',
    ];
    for (const tipo of tipos) expect(ICONO_AVISO[tipo], tipo).toBeTruthy();
    expect(ICONO_AVISO.escalado_soporte).toBe('soporte');
    expect(ICONO_AVISO.devuelto_lab).toBe('restaurar');
    expect(ICONO_AVISO.vencimiento).toBe('vencimiento');
    expect(ICONO_AVISO.suplencia_solicitada).toBe('ceder');
    expect(ICONO_AVISO.suplencia_resuelta).toBe('usuarios');
    expect(ICONO_AVISO.stock_bajo).toBe('insumo');
    expect(ICONO_AVISO.lab_sin_apertura).toBe('abrirLab');
    expect(ICONO_AVISO.mantenimiento_vencido).toBe('preventivo');
    expect(ICONO_AVISO.cuenta_en_espera).toBe('cuentas');
    // The novedad aviso was removed with the Novedades feature (migration 0060)
    expect(Object.keys(ICONO_AVISO)).not.toContain('novedad');
  });
});

describe('bell links', () => {
  it('sends an account waiting for approval to /usuarios, also for old avisos that stored /auxiliares', () => {
    expect(destinoAviso({ tipo: 'cuenta_en_espera', enlace: '/auxiliares' })).toBe('/usuarios');
    expect(destinoAviso({ tipo: 'cuenta_en_espera', enlace: null })).toBe('/usuarios');
    expect(destinoAviso({ tipo: 'vencimiento', enlace: '/vencimientos' })).toBe('/vencimientos');
    expect(destinoAviso({ tipo: 'vencimiento', enlace: null })).toBeNull();
  });
});
