# Sistema de Asignación de Laboratorios — UPDS

Aplicación web en **Angular 22** del sistema unificado de la UPDS: asignación de laboratorios y aulas
con calendario, cesiones, eventos y defensas, operación de auxiliares y panel de Soporte técnico.
Los datos viven en PostgreSQL detrás de la API FastAPI (`../backend-fastapi`); el esquema `horarios.*`
lo crean las migraciones alembic (portadas de los antiguos scripts de Supabase).

## Funcionalidades

El menú tiene solo **4 pantallas**. Todo lo demás se hace con clics y los formularios se abren como **paneles laterales**, sin cambiar de página.

| Pantalla | Qué hace |
|---|---|
| **Laboratorios** | Tarjetas por laboratorio con los bloques del día (libre / ocupado) y el estado **en vivo**, más una vista de **grilla**. **Clic en un laboratorio** abre su panel con la semana completa y las clases asignadas, cada una con sus botones **Ceder** y **Editar**. |
| **Calendario** | Mes / semana / día / agenda, con filtros. Arrastre sobre un horario libre para crear un evento, una defensa o una clase. Clic en una clase: reubicar, suspender, ceder o editar. |
| **Registros** | Pestañas: Asignaciones, Cesiones, Eventos y defensas, y Conflictos. Exporta a Excel. |
| **Configuración** | Pestañas: Laboratorios y aulas, Docentes, Materias, Carreras, Feriados y Usuarios (solo admin). |

### Asignación de una clase
1. Elija el **sistema** con los botones:
   - **Modular presencial / semipresencial**: haga **clic en los días** de clase en el calendario (se ven 2 meses a la vez). Marque el primero y pulse **«Completar 20 días»** (o 4 sábados) para llenar el módulo saltando los feriados.
   - **Semestral**: ponga la **fecha de inicio** y el fin se calcula solo (**6 meses**). Se puede extender unos días, pero **nunca llegar a 7 meses** (lo valida también la base de datos).
2. Carrera, docente, materia y grupo.
3. Horario: días de la semana, bloque (u hora manual) y laboratorio. El sistema **verifica choques al momento** y sugiere los laboratorios **libres en todos esos días**.

### Ceder un laboratorio
Clic en el laboratorio → en la clase, **Ceder** → marque **qué días se va** el docente (solo se habilitan sus días reales de clase; los ya cedidos aparecen bloqueados) → escriba **a qué aula se va** (ej. C-29) → elija **qué docente viene** y **qué materia** viene a dictar → listo.

> El sistema maneja **solo laboratorios**. El aula a la que va el docente que cede es un dato informativo: no se controla su ocupación.

### Eventos y defensas
Tienen **prioridad**: si chocan con clases, el sistema **obliga** a elegir a qué laboratorio se mueve cada docente afectado (o suspender la clase) antes de guardar.

**Roles (4):**
- `admin` — todo, incluida la gestión de usuarios y la asignación de roles.
- `decano` — gestiona los **horarios de clase** (asignaciones, cesiones, eventos y defensas).
- `encargado` — supervisa la **operación** (turnos, atenciones, mantenimiento) y también edita horarios.
- `auxiliar` — abre/cierra su **turno**, registra **atenciones** y **mantenimiento**, y **solo ve** los horarios.

El menú de **operación** tiene tres apartados independientes:
- **Reporte de turno** — cada turno deja sus **novedades** y una lista de **tareas pendientes**; el siguiente turno las ve arriba y las va marcando como hechas.
- **Atenciones** — **tickets**: se elige el laboratorio, el tipo, el **motivo** y la **solución**, y se marcan en el **croquis** las PCs donde se hizo. Cada PC marcada es un ticket (20 PCs = 20 tickets), y en la lista se ven agrupados. La solución es opcional y el estado (resuelto / en proceso / pendiente) se elige aparte. En peticiones, soporte académico, etc. el laboratorio y las PCs son opcionales. Se pueden marcar **colaboradores** (otros auxiliares que ayudaron).
- **Desempeño** (admin y encargado) — dashboard del mes: tickets por día, ranking de auxiliares (registró / colaboró), qué tipo de trabajos se hicieron, PCs por estado en cada laboratorio, detalle por auxiliar y PCs con más tickets. Exporta a Excel.
- **Auxiliares** (admin y encargado) — listado del equipo con su **turno habitual** (se rota cada mes) y la **rotación de sábados**.

En **Laboratorios**, al tocar un laboratorio se abre su **croquis** dibujado como el plano real: la mesa del docente (`PCDOCENTE1`) a la izquierda y mesas de 4 PCs **SCPC** (SCPC + nº de lab + nº de máquina: LAB-01 → `SCPC101`…`SCPC130`, LAB-02 → `SCPC201`…). Se toca una PC para marcarla **activa / inactiva / mantenimiento / de baja**, o **Cambiar varias** para marcar muchas a la vez. **Generar PCs** las crea en lote y luego **Agregar más PCs** sigue la numeración.

### Reglas que valida la base de datos
- El mismo laboratorio no puede estar ocupado a la misma hora por docentes distintos.
- El mismo docente no puede estar en dos ambientes a la vez. Si coincide en el mismo ambiente y a la misma hora, se toma como grupos fusionados y se permite.
- Un evento o defensa no se guarda si choca con una clase y no se la reubicó.
- Semestral: duración menor a 7 meses. Modular: solo los días permitidos (presencial de lunes a viernes, semipresencial solo sábados).
- Solo se cede en días reales de clase, y el mismo día no se puede ceder dos veces.
- En los feriados no se generan clases.

---

## Ejecutar

La app solo habla con la API: `apiUrl: '/api'` (`src/environments/environment.ts`).

### Imagen (Docker)
La imagen (`Dockerfile` multi-stage: `ng build` en Node 24 → nginx) sirve la app en `:4213` y
reenvía `/api/` a la API FastAPI (`api:5013`), así que el navegador queda en el mismo origen y no hace falta CORS.
La levantan los stacks de `deploy/prod` y `deploy/dev` (ver `CONTRIBUTING.md`).

### Desarrollo local
```bash
npm install
npm start            # http://localhost:4200, proxy de /api a 127.0.0.1:5013 (proxy.conf.json)
npx ng build --configuration development
```

## Estructura

```
src/app/core/                Servicios: API, auth, catálogos, ocupación, fechas, modelos
src/app/compartido/          Componentes reutilizables: íconos (Lucide), panel lateral, modal,
                             buscador, calendario de fechas, detalle de ocupación, tabla CRUD
src/app/paginas/             Pantallas: panel (laboratorios), calendario, registros, configuración
                             y los formularios que se abren en panel lateral
```

## Modelo de datos (resumen)

- `asignaciones` (docente + materia + carrera + sistema + fecha inicio/fin) → `asignacion_fechas` (días marcados, solo en modular) y `asignacion_horarios` (día de la semana, horas y ambiente; un día puede tener otro laboratorio u otra hora).
- `cesiones` + `cesion_fechas`: quién recibe y en qué fechas.
- `reubicaciones`: excepción de una clase en una fecha concreta (otro ambiente, otra hora o suspendida). Las crean las cesiones, los eventos o el auxiliar.
- `reservas` + `reserva_horarios`: eventos, defensas o mantenimiento, por ambiente y fecha. Los tipos están en `tipos_reserva`, así que se pueden agregar nuevos tipos sin tocar código.
- `fn_ocupaciones(desde, hasta)` convierte todo en ocupaciones por fecha real. El calendario, las tarjetas y los choques se calculan a partir de esa función.
