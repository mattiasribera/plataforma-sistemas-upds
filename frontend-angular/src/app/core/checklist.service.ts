import { inject, Injectable } from '@angular/core';
import { ApiService } from './api.service';
import { ResumenChecklist, TurnoCodigo } from './modelos';

export type TipoChecklist = 'apertura' | 'cierre';

/** A configurable checklist point (`horarios.checklist_items`) */
export interface ChecklistItem {
  id: number;
  tipo: TipoChecklist;
  texto: string;
  ayuda: string | null;
  orden: number;
  activo: boolean;
}

/** One answer stored with an open/close ticket */
export interface RespuestaChecklist {
  id: number;
  item_id: number | null;
  /** Item text when it was answered (snapshot) */
  texto: string;
  ok: boolean;
  nota: string | null;
  /** Lab attention this problem was turned into */
  atencion_id: number | null;
}

/** Checklist of an open/close ticket */
export interface LabChecklist {
  id: number;
  /** Null only while it is an autosaved draft (`estado` borrador) */
  atencion_id: number | null;
  estado?: 'borrador' | 'confirmado';
  tipo: TipoChecklist;
  ambiente_id: number | null;
  ambiente_codigo: string | null;
  fecha: string;
  turno: string;
  autor: string | null;
  respuestas: RespuestaChecklist[];
}

/** How many points were fine and how many had a problem */
export function conteoRespuestas(respuestas: readonly RespuestaChecklist[]): { ok: number; problemas: number } {
  const ok = respuestas.filter((r) => r.ok).length;
  return { ok, problemas: respuestas.length - ok };
}

/** A draft is mine for one lab, tipo and turno of today */
export interface ClaveBorrador {
  ambiente_id: number;
  tipo: TipoChecklist;
  turno: TurnoCodigo;
}

/** Guided open/close checklist of the labs (items in Configuración, answers with the ticket) */
@Injectable({ providedIn: 'root' })
export class ChecklistService {
  private readonly api = inject(ApiService);

  /** Active items of a tipo (or every item, active or not, with `todos`) */
  items(tipo?: TipoChecklist, todos = false): Promise<ChecklistItem[]> {
    return this.api.get<ChecklistItem[]>('/checklist-items', { ...(tipo ? { tipo } : {}), todos });
  }

  crearItem(item: Pick<ChecklistItem, 'tipo' | 'texto' | 'ayuda' | 'orden'>): Promise<ChecklistItem> {
    return this.api.post<ChecklistItem>('/checklist-items', item);
  }

  actualizarItem(id: number, cambios: Partial<Pick<ChecklistItem, 'texto' | 'ayuda' | 'orden' | 'activo'>>): Promise<ChecklistItem> {
    return this.api.patch<ChecklistItem>(`/checklist-items/${id}`, cambios);
  }

  eliminarItem(id: number): Promise<void> {
    return this.api.delete(`/checklist-items/${id}`);
  }

  /** Stores the answers of an open/close ticket (every active item of its tipo) */
  guardar(atencionId: number, respuestas: { item_id: number; ok: boolean; nota: string | null }[]): Promise<LabChecklist> {
    return this.api.post<LabChecklist>('/lab-checklists', { atencion_id: atencionId, respuestas });
  }

  /** Confirmed checklist summaries of one turno: today (cierre de turno form) or a past La Paz day (history) */
  resumenTurno(turno: TurnoCodigo, fecha?: string | null): Promise<ResumenChecklist[]> {
    return this.api.get<ResumenChecklist[]>('/lab-checklists', fecha ? { turno, fecha } : { turno });
  }

  /** One checklist with every answer (a confirmed one, or my own draft) */
  ver(id: number): Promise<LabChecklist> {
    return this.api.get<LabChecklist>(`/lab-checklists/${id}`);
  }

  /** My autosaved draft of today for that lab, tipo and turno (null when there is none) */
  borrador(clave: ClaveBorrador): Promise<LabChecklist | null> {
    return this.api.get<LabChecklist | null>('/lab-checklists/borrador', { ...clave });
  }

  /** Stores one answer of my draft right away (the first one creates it) */
  guardarRespuesta(clave: ClaveBorrador, itemId: number, respuesta: { ok: boolean; nota: string | null }): Promise<LabChecklist> {
    return this.api.put<LabChecklist>(`/lab-checklists/borrador/respuestas/${itemId}`, { ...clave, ...respuesta });
  }

  /** Un-answers one point of my draft */
  quitarRespuesta(clave: ClaveBorrador, itemId: number): Promise<void> {
    const q = new URLSearchParams({ ambiente_id: String(clave.ambiente_id), tipo: clave.tipo, turno: clave.turno });
    return this.api.delete(`/lab-checklists/borrador/respuestas/${itemId}?${q.toString()}`);
  }

  /** Confirms my draft with its open/close ticket; each "problema" becomes one ticket (once) */
  confirmar(clave: ClaveBorrador, atencionId: number): Promise<LabChecklist> {
    return this.api.post<LabChecklist>('/lab-checklists/borrador/confirmar', { ...clave, atencion_id: atencionId });
  }

  /** One tap: a "problema" answer becomes a pending lab attention */
  problemaAAtencion(checklistId: number, respuestaId: number): Promise<{ id: number; descripcion: string }> {
    return this.api.post(`/lab-checklists/${checklistId}/respuestas/${respuestaId}/atencion`);
  }
}
