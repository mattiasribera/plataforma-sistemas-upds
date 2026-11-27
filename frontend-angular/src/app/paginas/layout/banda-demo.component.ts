import { Component, inject } from '@angular/core';
import { AuthService } from '../../core/auth.service';

/** Top banner of the public portfolio demo (the backend runs with `DEMO_MODE`, docs/DEMO.md) */
@Component({
  selector: 'app-banda-demo',
  template: `
    @if (auth.modoDemo()) {
      <p data-banda="demo" role="note" class="border-b border-borde bg-acento-suave px-4 py-1.5 text-center font-titulo text-[12.5px] font-semibold text-acento-texto">Demo — los datos se reinician cada noche</p>
    }
  `,
})
export class BandaDemoComponent {
  protected readonly auth = inject(AuthService);
}
