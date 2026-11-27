import { Component, computed, input } from '@angular/core';
import { EstadoChipComponent } from '../../compartido/estado-chip.component';
import { FechaPipe } from '../../compartido/fecha.pipe';
import { CodigoQrComponent } from '../../compartido/codigo-qr.component';
import { AmbientePc, SoftwarePc } from '../../core/modelos';

const ESTADOS_SOFTWARE = {
  instalado: { etiqueta: 'Instalado', tono: 'exito' },
  falta: { etiqueta: 'Falta', tono: 'aviso' },
  dañado: { etiqueta: 'Dañado', tono: 'error' },
} as const;

/** Specs + inventory card and software list of one PC (presentational) */
@Component({
  selector: 'app-ficha-pc-datos',
  imports: [CodigoQrComponent, EstadoChipComponent, FechaPipe],
  template: `
    <div class="grid gap-4 lg:grid-cols-3">
      <section class="tarjeta p-4 lg:col-span-2" aria-labelledby="fp-datos">
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="fp-datos" class="text-sm font-semibold uppercase tracking-wide text-slate-500">Equipo e inventario</h2>
          <app-estado-chip [estado]="pc().estado" />
        </div>
        @if (pc().estado !== 'operativa' && (pc().estado_detalle || pc().motivo_baja)) {
          <p class="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {{ pc().estado_detalle || pc().motivo_baja }}
            @if (pc().estado_en) { <span class="text-xs"> · {{ pc().estado_en | fecha: 'fechaHora' }}{{ pc().cambio ? ' · ' + pc().cambio?.nombre_completo : '' }}</span> }
          </p>
        }
        <dl class="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          @for (d of datos(); track d.etiqueta) {
            <div class="flex justify-between gap-3 border-b border-slate-100 py-1 dark:border-slate-800">
              <dt class="text-slate-500">{{ d.etiqueta }}</dt>
              <dd class="text-right font-medium" [class.font-mono]="d.mono" [class.text-slate-400]="!d.valor">{{ d.valor || '—' }}</dd>
            </div>
          }
        </dl>
        @if (pc().notas) { <p class="mt-3 text-sm text-slate-600">{{ pc().notas }}</p> }
      </section>

      <div class="space-y-4">
      @if (urlQr()) {
        <section class="tarjeta flex items-center gap-4 p-4" aria-labelledby="fp-qr">
          <app-codigo-qr [texto]="urlQr()" [tamano]="104" [etiqueta]="'QR de la ficha de ' + pc().etiqueta" />
          <div class="min-w-0 text-sm">
            <h2 id="fp-qr" class="text-sm font-semibold uppercase tracking-wide text-slate-500">Código QR</h2>
            <p class="mt-1 text-slate-600">Pégalo en la PC: al escanearlo se abre esta ficha.</p>
          </div>
        </section>
      }
      <section class="tarjeta p-4" aria-labelledby="fp-software">
        <h2 id="fp-software" class="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Software</h2>
        <ul class="space-y-1.5">
          @for (s of software(); track s.software_id) {
            <li class="flex items-center justify-between gap-2 text-sm">
              <span class="min-w-0 truncate">{{ s.nombre }}</span>
              <app-estado-chip [estado]="s.estado" [mapa]="estadosSoftware" />
            </li>
          } @empty {
            <li class="text-sm text-slate-500">El laboratorio no tiene software asignado.</li>
          }
        </ul>
      </section>
      </div>
    </div>
  `,
})
export class FichaPcDatosComponent {
  readonly pc = input.required<AmbientePc>();
  readonly software = input<SoftwarePc[]>([]);
  /** Absolute URL of this ficha, shown as a QR (empty hides it) */
  readonly urlQr = input('');

  protected readonly estadosSoftware = ESTADOS_SOFTWARE;

  protected readonly datos = computed(() => {
    const p = this.pc();
    const fecha = (v: string | null) => (v ? v.split('-').reverse().join('/') : null);
    return [
      { etiqueta: 'Procesador', valor: p.procesador },
      { etiqueta: 'RAM', valor: p.ram },
      { etiqueta: 'Almacenamiento', valor: p.almacenamiento },
      { etiqueta: 'Monitor', valor: p.monitor },
      { etiqueta: 'Periféricos', valor: p.perifericos },
      { etiqueta: 'Código de activo', valor: p.codigo_activo, mono: true },
      { etiqueta: 'Marca / modelo', valor: [p.marca, p.modelo].filter(Boolean).join(' ') || null },
      { etiqueta: 'N.º de serie', valor: p.numero_serie, mono: true },
      { etiqueta: 'Fecha de compra', valor: fecha(p.fecha_compra) },
      { etiqueta: 'Garantía hasta', valor: fecha(p.garantia_hasta) },
      { etiqueta: 'MAC', valor: p.mac, mono: true },
      { etiqueta: 'IP', valor: p.ip, mono: true },
    ];
  });
}
