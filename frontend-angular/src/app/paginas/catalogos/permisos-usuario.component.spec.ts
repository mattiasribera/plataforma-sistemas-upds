import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../core/auth.service';
import { NotificacionesService } from '../../core/notificaciones.service';
import { MatrizPermisos, PermisosUsuario, UsuariosService } from '../../core/usuarios.service';
import { PermisosUsuarioComponent } from './permisos-usuario.component';

const MATRIZ: MatrizPermisos = {
  modulos: [
    { codigo: 'mi_turno', etiqueta: 'Mi turno', nivel_maximo: 'editar' },
    { codigo: 'guias', etiqueta: 'Guías rápidas', nivel_maximo: 'ver' },
    { codigo: 'objetos_perdidos', etiqueta: 'Objetos perdidos', nivel_maximo: 'editar' },
  ],
  roles: {},
};

const DATOS: PermisosUsuario = {
  usuario_id: 7,
  role: 'Tecnico',
  rol: 'tecnico',
  defecto: { mi_turno: 'editar', guias: 'sin_acceso', objetos_perdidos: 'sin_acceso' },
  excepciones: { objetos_perdidos: { nivel: 'ver', updated_by: 1, updated_at: '2026-11-01T10:00:00Z' } },
  efectivo: { mi_turno: 'editar', guias: 'sin_acceso', objetos_perdidos: 'ver' },
};

async function montar(soloLectura = false) {
  TestBed.resetTestingModule();
  const servicio = {
    matrizPermisos: vi.fn(() => Promise.resolve(MATRIZ)),
    permisos: vi.fn(() => Promise.resolve(DATOS)),
    guardarPermisos: vi.fn(() => Promise.resolve(DATOS)),
  };
  TestBed.configureTestingModule({
    imports: [PermisosUsuarioComponent],
    providers: [
      { provide: UsuariosService, useValue: servicio },
      { provide: AuthService, useValue: { recargarPerfil: vi.fn() } },
      { provide: NotificacionesService, useValue: { exito: vi.fn(), error: vi.fn() } },
    ],
  });
  const fixture = TestBed.createComponent(PermisosUsuarioComponent);
  fixture.componentRef.setInput('usuario', { usuario_id: 7, nombre_completo: 'Ana Pérez', role: 'Tecnico' });
  fixture.componentRef.setInput('soloLectura', soloLectura);
  fixture.detectChanges();
  // The two loads resolve in a later task than the first change detection
  await new Promise((r) => setTimeout(r));
  await fixture.whenStable();
  fixture.detectChanges();
  const raiz = fixture.nativeElement as HTMLElement;
  const columna = (titulo: string) =>
    [...raiz.querySelectorAll('section')].find((s) => s.querySelector('h3')?.textContent?.trim() === titulo)!;
  const tarjetas = (titulo: string) =>
    [...columna(titulo).querySelectorAll('li.cdk-drag p:first-child')].map((p) => p.textContent?.trim());
  const tarjeta = (nombre: string) =>
    [...raiz.querySelectorAll<HTMLElement>('li.cdk-drag')].find((li) => li.querySelector('p')?.textContent?.trim() === nombre)!;
  return { fixture, servicio, raiz, tarjetas, tarjeta };
}

describe('PermisosUsuarioComponent board', () => {
  it('puts each screen in the column of its current level and marks exceptions', async () => {
    const { tarjetas, tarjeta } = await montar();
    expect(tarjetas('Editar')).toEqual(['Mi turno']);
    expect(tarjetas('Ver')).toEqual(['Objetos perdidos']);
    expect(tarjetas('Sin acceso')).toEqual(['Guías rápidas']);
    expect(tarjeta('Objetos perdidos').textContent).toContain('Excepción · rol: Sin acceso');
    expect(tarjeta('Mi turno').textContent).not.toContain('Excepción');
  });

  it('moves a card one column with its arrow and saves only that change', async () => {
    const { fixture, servicio, tarjetas, tarjeta, raiz } = await montar();
    tarjeta('Mi turno').querySelector<HTMLButtonElement>('button[aria-label="Pasar Mi turno a Ver"]')!.click();
    fixture.detectChanges();
    expect(tarjetas('Ver')).toContain('Mi turno');
    expect(tarjeta('Mi turno').textContent).toContain('Sin guardar');
    const guardar = [...raiz.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Guardar'))!;
    expect(guardar.textContent?.trim()).toBe('Guardar (1)');
    guardar.click();
    await fixture.whenStable();
    expect(servicio.guardarPermisos).toHaveBeenCalledWith(7, { mi_turno: 'ver' });
  });

  it('moving a card back to the role level clears the exception', async () => {
    const { fixture, servicio, tarjeta, raiz } = await montar();
    tarjeta('Objetos perdidos').querySelector<HTMLButtonElement>('button[aria-label="Pasar Objetos perdidos a Sin acceso"]')!.click();
    fixture.detectChanges();
    expect(tarjeta('Objetos perdidos').textContent).not.toContain('Excepción');
    [...raiz.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Guardar'))!.click();
    await fixture.whenStable();
    expect(servicio.guardarPermisos).toHaveBeenCalledWith(7, { objetos_perdidos: null });
  });

  it('never offers Editar for a read-only screen', async () => {
    const { fixture, tarjeta } = await montar();
    const guias = tarjeta('Guías rápidas');
    expect(guias.querySelector('button[aria-label="Pasar Guías rápidas a Ver"]')).not.toBeNull();
    expect(guias.textContent).toContain('Solo lectura');
    guias.querySelector<HTMLButtonElement>('button[aria-label="Pasar Guías rápidas a Ver"]')!.click();
    fixture.detectChanges();
    expect(tarjeta('Guías rápidas').querySelector('button[aria-label="Pasar Guías rápidas a Editar"]')).toBeNull();
  });

  it('has no move controls for a viewer with usuarios ver only', async () => {
    const { raiz } = await montar(true);
    expect(raiz.querySelectorAll('button[aria-label^="Pasar"]').length).toBe(0);
    expect(raiz.textContent).toContain('Solo puedes ver estos permisos.');
  });
});
