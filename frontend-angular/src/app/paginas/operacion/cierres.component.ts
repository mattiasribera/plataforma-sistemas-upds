import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ModalComponent } from '../../compartido/modal.component';
import { AuthService } from '../../core/auth.service';
import { PermisosService } from '../../core/permisos.service';
import { EstadoCierre, ReporteTurno } from '../../core/modelos';
import { NotificacionesService } from '../../core/notificaciones.service';
import { OperacionService } from '../../core/operacion.service';
import { CierresListaComponent, DecisionCierre } from './cierres-lista.component';
import { ConfirmacionService } from '../../core/confirmacion.service';

const PESTANAS: { valor: EstadoCierre; texto: string }[] = [
  { valor: 'pendiente', texto: 'Pendientes' },
  { valor: 'validado', texto: 'Validados' },
  { valor: 'rechazado', texto: 'Rechazados' },
];

/**
 * Shift-close validation (container), ported from Django's "cierres" tab:
 * Jefe/Encargado validate or reject the closes (`reportes_turno`) that are
 * still pending. Nobody decides on their own close (rule in the API); editing
 * a decided close sends it back to pending.
 */
@Component({
  selector: 'app-cierres',
  imports: [RouterLink, ModalComponent, CierresListaComponent],
  template: `
    <header class="mb-4">
      <h1 class="text-2xl font-bold">Cierres de turno</h1>
      <p class="mt-0.5 text-sm text-slate-600">
        Valida o rechaza los cierres de turno de los auxiliares. Si el autor edita un cierre ya revisado, vuelve a pendiente.
        <a routerLink="/turno" class="toque inline-flex items-center text-acento-texto hover:underline">Ver reportes de turno</a>
      </p>
    </header>

    <div class="mb-3 flex rounded-lg bg-superficie-3 p-0.5 sm:w-fit">
      @for (p of pestanas; track p.valor) {
        <button type="button" class="toque flex-1 rounded-md px-3 py-1 text-sm font-medium transition" [attr.aria-pressed]="estado() === p.valor"
                [class]="estado() === p.valor ? 'bg-superficie text-acento-texto shadow-sombra-1' : 'text-texto-2'"
                (click)="cambiarEstado(p.valor)">{{ p.texto }}</button>
      }
    </div>

    <app-cierres-lista [puedeDecidir]="permisos.puedeEditar('equipo')" [cierres]="cierres()" [fotos]="urls()" [esPropio]="esPropio" [ocupado]="ocupado()"
                       [cargando]="cargando()" vacio="No hay cierres en este estado"
                       (decidir)="decidir($event)" (verFoto)="fotoGrande.set($event)" />

    <app-modal [abierto]="!!fotoGrande()" [titulo]="fotoGrande()?.titulo ?? ''" ancho="lg" [cerrarConFondo]="true" (cerrar)="fotoGrande.set(null)">
      @if (fotoGrande(); as f) {
        <img [src]="f.url" [alt]="f.titulo" class="mx-auto max-h-[70vh] rounded-lg object-contain">
      }
    </app-modal>
  `,
})
export class CierresComponent implements OnInit, OnDestroy {
  private readonly confirmacion = inject(ConfirmacionService);
  private readonly auth = inject(AuthService);
  protected readonly permisos = inject(PermisosService);
  private readonly servicio = inject(OperacionService);
  private readonly notificaciones = inject(NotificacionesService);

  protected readonly pestanas = PESTANAS;
  protected readonly estado = signal<EstadoCierre>('pendiente');
  protected readonly cierres = signal<ReporteTurno[]>([]);
  protected readonly cargando = signal(false);
  protected readonly ocupado = signal<number | null>(null);
  /** Local blob URLs of the key photos (report id -> url) */
  protected readonly urls = signal<Map<number, string>>(new Map());
  protected readonly fotoGrande = signal<{ url: string; titulo: string } | null>(null);
  private pedido = 0;

  protected readonly esPropio = (r: ReporteTurno): boolean => !!r.auxiliar_id && r.auxiliar_id === this.auth.perfil()?.id;

  ngOnInit(): void {
    void this.cargar();
  }

  ngOnDestroy(): void {
    this.liberarFotos();
  }

  protected cambiarEstado(estado: EstadoCierre): void {
    this.estado.set(estado);
    void this.cargar();
  }

  protected async cargar(): Promise<void> {
    const pedido = ++this.pedido;
    this.cargando.set(true);
    try {
      const lista = await this.servicio.listarCierres(this.estado());
      if (pedido !== this.pedido) return;
      this.cierres.set(lista);
      void this.descargarFotos(lista, pedido);
    } catch (e) {
      if (pedido === this.pedido) this.notificaciones.error(e, 'No se cargaron los cierres');
    } finally {
      if (pedido === this.pedido) this.cargando.set(false);
    }
  }

  protected async decidir({ reporte, estado }: DecisionCierre): Promise<void> {
    const autor = reporte.autor?.nombre_completo ?? 'sin autor';
    if (estado === 'rechazado' && !(await this.confirmacion.pedir({ titulo: '¿Rechazar este cierre?', mensaje: `Se rechaza el cierre de ${autor}.`, aceptar: 'Sí, rechazar', peligro: false }))) return;
    this.ocupado.set(reporte.id);
    try {
      await this.servicio.decidirCierre(reporte.id, estado);
      this.notificaciones.exito(estado === 'validado' ? 'Cierre validado' : 'Cierre rechazado');
      await this.cargar();
    } catch (e) {
      this.notificaciones.error(e, 'No se guardó la decisión');
    } finally {
      this.ocupado.set(null);
    }
  }

  private liberarFotos(): void {
    for (const url of this.urls().values()) URL.revokeObjectURL(url);
    this.urls.set(new Map());
  }

  /** Downloads the key photos, three at a time; expired ones are just not shown */
  private async descargarFotos(lista: ReporteTurno[], pedido: number): Promise<void> {
    this.fotoGrande.set(null);
    this.liberarFotos();
    const faltan = lista.filter((r) => r.foto_path).map((r) => r.id);
    const mapa = new Map<number, string>();
    const descargar = async (): Promise<void> => {
      for (let id = faltan.shift(); id !== undefined; id = faltan.shift()) {
        try {
          const url = URL.createObjectURL(await this.servicio.fotoCierre(id));
          if (pedido !== this.pedido) {
            URL.revokeObjectURL(url);
            return;
          }
          mapa.set(id, url);
          this.urls.set(new Map(mapa));
        } catch {
          /* expired or missing photo */
        }
      }
    };
    await Promise.all([descargar(), descargar(), descargar()]);
  }
}
