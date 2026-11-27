import { Component, computed, input } from '@angular/core';
import qrcode from 'qrcode-generator';

/**
 * QR code drawn as inline SVG (presentational). Generated in the browser with
 * `qrcode-generator` (no network, no CDN); the modules become one SVG path, so
 * nothing is injected as HTML. Error correction M survives a scuffed sticker.
 */
@Component({
  selector: 'app-codigo-qr',
  host: { class: 'inline-block' },
  template: `
    <svg [attr.viewBox]="'0 0 ' + qr().lado + ' ' + qr().lado" [attr.width]="tamano()" [attr.height]="tamano()"
         shape-rendering="crispEdges" role="img" [attr.aria-label]="etiqueta() || 'Código QR'">
      <rect [attr.width]="qr().lado" [attr.height]="qr().lado" fill="#fff" />
      <path [attr.d]="qr().camino" fill="#000" />
    </svg>
  `,
})
export class CodigoQrComponent {
  /** Text to encode (an absolute URL for the PC stickers) */
  readonly texto = input.required<string>();
  /** Size on screen/paper, any CSS length (e.g. 120, '28mm') */
  readonly tamano = input<number | string>(128);
  readonly etiqueta = input('');

  protected readonly qr = computed(() => {
    const codigo = qrcode(0, 'M');
    codigo.addData(this.texto(), 'Byte');
    codigo.make();
    const n = codigo.getModuleCount();
    const margen = 2;
    let camino = '';
    for (let fila = 0; fila < n; fila++) {
      for (let col = 0; col < n; col++) {
        if (codigo.isDark(fila, col)) camino += `M${col + margen},${fila + margen}h1v1h-1z`;
      }
    }
    return { lado: n + margen * 2, camino };
  });
}
