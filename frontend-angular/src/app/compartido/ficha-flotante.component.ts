import { Component, ElementRef, OnInit, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UsuarioPresencia } from '../core/inicio-soporte.service';
import { FichaPc, Perfil, TurnoCodigo } from '../core/modelos';
import { rutaFichaPc } from '../core/ficha-pc';
import { TIPOS_TICKET } from '../core/tickets';
import { ESTADOS_SALA } from '../paginas/centro/salas-ahora';
import { EstadoLaboratorio, motivosSemaforo } from '../paginas/laboratorios/semaforo-laboratorio';
import { EstadoChipComponent } from './estado-chip.component';
import { FechaPipe } from './fecha.pipe';
import { TipoFicha, textoEquipos } from './ficha';
import { FichasService } from './ficha.service';

const NOMBRE_TURNO: Record<TurnoCodigo, string> = { M: 'Mañana', MD: 'Mediodía', T: 'Tarde', N: 'Noche' };
const NOMBRE_ROL: Record<string, string> = {
  admin: 'Jefe', auxiliar: 'Auxiliar', decano: 'Decano', encargado: 'Encargado de auxiliares',
  invitado: 'Invitado', tecnico: 'Técnico',
};

type Datos =
  | { tipo: 'tecnico'; v: UsuarioPresencia }
  | { tipo: 'auxiliar'; v: Perfil }
  | { tipo: 'laboratorio'; v: EstadoLaboratorio }
  | { tipo: 'pc'; v: FichaPc };

/**
 * Hover card (presentational shell + its own lazy read): the essentials of a
 * person, a lab or a PC and a link to the full page. Opened by `appFicha`
 * inside a CDK overlay; skeleton while loading. Without the module behind the
 * data (`permitido` false) it shows only the name and reads nothing.
 */
@Component({
  selector: 'app-ficha-flotante',
  imports: [RouterLink, EstadoChipComponent, FechaPipe],
  host: { '(keydown)': 'teclado($event)', '(pointerenter)': 'entrar.emit()', '(pointerleave)': 'salir.emit()' },
  template: `
    <div class="ficha-flotante w-72 max-w-[calc(100vw-16px)] rounded-tarjeta border border-borde bg-superficie p-3.5 text-sm text-texto shadow-sombra-2"
         role="dialog" [attr.id]="idFicha()" [attr.aria-label]="nombre()" animate.enter="entra-flotante">
      @if (!permitido()) {
        <p class="font-titulo font-semibold">{{ nombre() }}</p>
      } @else if (datos(); as d) {
        @switch (d.tipo) {
          @case ('tecnico') {
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="truncate font-titulo font-semibold">{{ d.v.display_name }}</p>
                <p class="truncate text-xs text-texto-3">{{ d.v.role }}</p>
              </div>
              <app-estado-chip class="shrink-0" [estado]="d.v.estado_actual" />
            </div>
            <dl class="mt-2.5 space-y-1 text-[13px]">
              <div class="flex justify-between gap-3"><dt class="text-texto-3">Horario de hoy</dt><dd class="font-mono">{{ d.v.horario_hoy || 'Sin turno' }}</dd></div>
              @if (d.v.entra_a_las) { <div class="flex justify-between gap-3"><dt class="text-texto-3">Entra</dt><dd class="font-mono">{{ d.v.entra_a_las }}</dd></div> }
              <div class="flex justify-between gap-3"><dt class="text-texto-3">Atenciones hoy</dt><dd class="font-mono">{{ d.v.atenciones_hoy }}</dd></div>
            </dl>
            <a class="enlace-ficha" routerLink="/soporte/inicio" (click)="cerrar.emit()">Ver el equipo</a>
          }
          @case ('auxiliar') {
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="truncate font-titulo font-semibold">{{ d.v.nombre_completo }}</p>
                <p class="truncate text-xs text-texto-3">{{ rol(d.v.rol) }}</p>
              </div>
              @if (!d.v.activo) { <app-estado-chip class="shrink-0" estado="inactivo" etiqueta="Inactivo" /> }
            </div>
            <dl class="mt-2.5 space-y-1 text-[13px]">
              <div class="flex justify-between gap-3"><dt class="text-texto-3">Turno habitual</dt><dd>{{ d.v.turno_habitual ? turno(d.v.turno_habitual) : 'Sin turno fijo' }}</dd></div>
              <div class="flex justify-between gap-3"><dt class="text-texto-3">Correo</dt><dd class="min-w-0 truncate">{{ d.v.correo }}</dd></div>
            </dl>
            <a class="enlace-ficha" routerLink="/auxiliares" (click)="cerrar.emit()">Ver auxiliares</a>
          }
          @case ('laboratorio') {
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-mono text-xs font-semibold text-texto-3">{{ d.v.codigo }}</p>
                <p class="truncate font-titulo font-semibold">{{ d.v.nombre || d.v.codigo }}</p>
              </div>
              <span class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
                    [class]="estadosSala[d.v.semaforo].fondo + ' ' + estadosSala[d.v.semaforo].texto_tono">
                <span class="h-1.5 w-1.5 rounded-full" [class]="estadosSala[d.v.semaforo].punto" aria-hidden="true"></span>{{ estadosSala[d.v.semaforo].texto }}
              </span>
            </div>
            <p class="mt-2.5 text-[13px]">{{ equipos(d.v.pcs_operativas, d.v.total_pcs) }}</p>
            @if (motivos(d.v); as m) {
              @if (m.length) { <ul class="mt-1 space-y-0.5 text-[13px] text-texto-2">@for (x of m; track x) { <li>{{ x }}</li> }</ul> }
            }
            @if (d.v.ultima; as u) {
              <p class="mt-1.5 text-xs text-texto-3">Última: {{ tipoTicket(u.tipo) }} · {{ u.creado_en | fecha: 'fechaHora' }}{{ u.autor ? ' · ' + u.autor : '' }}</p>
            }
            <a class="enlace-ficha" routerLink="/laboratorios" [queryParams]="{ lab: d.v.ambiente_id }" (click)="cerrar.emit()">Ver ficha completa</a>
          }
          @case ('pc') {
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <p class="font-mono text-xs font-semibold text-texto-3">{{ d.v.pc.ambiente.codigo }}</p>
                <p class="truncate font-mono font-semibold">{{ d.v.pc.etiqueta }}</p>
              </div>
              <app-estado-chip class="shrink-0" [estado]="d.v.pc.estado" />
            </div>
            @if (specs(d.v); as s) { <p class="mt-2.5 text-[13px] text-texto-2">{{ s }}</p> }
            @if (d.v.linea.items[0]; as e) {
              <p class="mt-1.5 text-xs text-texto-3">Último: {{ e.titulo || e.detalle || e.tipo }} · {{ e.en | fecha: 'fechaHora' }}</p>
            } @else {
              <p class="mt-1.5 text-xs text-texto-3">Sin historial todavía.</p>
            }
            <a class="enlace-ficha" [routerLink]="rutaPc(d.v)" (click)="cerrar.emit()">Ver ficha completa</a>
          }
        }
      } @else if (error()) {
        <p class="font-titulo font-semibold">{{ nombre() }}</p>
        <p class="mt-1 text-[13px] text-texto-3">{{ error() }}</p>
      } @else {
        <p class="font-titulo font-semibold">{{ nombre() }}</p>
        <div class="mt-2.5 space-y-2" aria-hidden="true">
          <div class="h-3 w-3/4 animate-pulse rounded bg-superficie-3"></div>
          <div class="h-3 w-1/2 animate-pulse rounded bg-superficie-3"></div>
        </div>
        <span class="sr-only">Cargando…</span>
      }
    </div>
  `,
})
export class FichaFlotanteComponent implements OnInit {
  private readonly fichas = inject(FichasService);
  private readonly elemento = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly tipo = input.required<TipoFicha>();
  readonly fichaId = input.required<string | number>();
  readonly nombre = input('');
  readonly permitido = input(true);
  readonly idFicha = input('');
  readonly entrar = output<void>();
  readonly salir = output<void>();
  readonly cerrar = output<void>();
  /** Escape inside the card: close and give focus back to the name */
  readonly escapar = output<void>();

  protected readonly datos = signal<Datos | null>(null);
  protected readonly error = signal('');
  protected readonly estadosSala = ESTADOS_SALA;

  ngOnInit(): void {
    if (this.permitido()) void this.cargar();
  }

  /** First link of the card (keyboard: ↓ / Enter on the name moves here) */
  enfocarEnlace(): boolean {
    const enlace = this.elemento.nativeElement.querySelector<HTMLElement>('a[href]');
    enlace?.focus();
    return !!enlace;
  }

  protected teclado(e: KeyboardEvent): void {
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      this.escapar.emit();
    }
  }

  private async cargar(): Promise<void> {
    const id = this.fichaId();
    try {
      let d: Datos | null = null;
      switch (this.tipo()) {
        case 'tecnico': { const v = await this.fichas.tecnico(Number(id)); d = v && { tipo: 'tecnico', v }; break; }
        case 'auxiliar': { const v = await this.fichas.auxiliar(String(id)); d = v && { tipo: 'auxiliar', v }; break; }
        case 'laboratorio': { const v = await this.fichas.laboratorio(Number(id)); d = v && { tipo: 'laboratorio', v }; break; }
        case 'pc': d = { tipo: 'pc', v: await this.fichas.pc(Number(id)) }; break;
      }
      if (d) this.datos.set(d);
      else this.error.set('Sin datos para mostrar.');
    } catch {
      this.error.set('No se pudieron cargar los datos.');
    }
  }

  protected rol(r: string): string { return NOMBRE_ROL[r] ?? r; }
  protected turno(t: TurnoCodigo): string { return NOMBRE_TURNO[t] ?? t; }
  protected equipos(operativas: number, total: number): string { return textoEquipos(operativas, total); }
  protected motivos(l: EstadoLaboratorio): string[] { return l.semaforo === 'verde' ? [] : motivosSemaforo(l).slice(0, 2); }
  protected tipoTicket(t: string): string { return TIPOS_TICKET[t as keyof typeof TIPOS_TICKET]?.texto ?? t; }
  protected specs(f: FichaPc): string { return [f.pc.procesador, f.pc.ram, f.pc.almacenamiento].filter(Boolean).join(' · '); }
  protected rutaPc(f: FichaPc): string[] { return rutaFichaPc(f.pc.ambiente.codigo, f.pc.id); }
}
