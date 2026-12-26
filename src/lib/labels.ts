// Etiquetas en español para los valores de enumeración mostrados en la interfaz.

export const LABELS = {
  role: { OWNER: "Propietario", ADMIN: "Administrador", MEMBER: "Miembro", VIEWER: "Lector" },
  dataOrigin: { REAL: "Real", TEST: "Prueba", DEMO: "Demostración" },
  productType: { DIGITAL: "Digital", PHYSICAL: "Físico", SERVICE: "Servicio" },
  /** Tipo de producto dentro de una frase: «un producto digital», «un producto de servicio». */
  productTypeInSentence: { DIGITAL: "digital", PHYSICAL: "físico", SERVICE: "de servicio" },
  productStatus: { DRAFT: "Borrador", ACTIVE: "Activo", PAUSED: "Pausado", ARCHIVED: "Archivado" },
  availability: { AVAILABLE: "Disponible", LIMITED: "Limitado", OUT_OF_STOCK: "Agotado", PREORDER: "Preventa" },
  productSourcing: { OWN: "Propio", DROPSHIPPING: "Dropshipping", MADE_TO_ORDER: "Bajo pedido", DIGITAL: "Digital" },
  productSort: {
    reciente: "Más recientes", precio_asc: "Precio: de menor a mayor", precio_desc: "Precio: de mayor a menor",
    margen_asc: "Margen: de menor a mayor", margen_desc: "Margen: de mayor a menor",
  },
  productView: { tabla: "Tabla", cuadricula: "Cuadrícula" },
  stockFilter: { stock_bajo: "Stock bajo o agotado" },
  researchStatus: { DRAFT: "Borrador", IN_PROGRESS: "En curso", COMPLETED: "Completada", ARCHIVED: "Archivada" },
  findingKind: { FACT: "Hecho", INFERENCE: "Inferencia", HYPOTHESIS: "Hipótesis" },
  findingCategory: {
    PROBLEM: "Problema", SOLUTION: "Solución existente", COMPETITOR: "Competidor", PRICE: "Precio observado",
    RISK: "Riesgo", DEMAND: "Demanda", CUSTOMER: "Cliente", OTHER: "Otro",
  },
  confidence: { LOW: "Baja", MEDIUM: "Media", HIGH: "Alta" },
  experimentType: { INTERVIEW: "Entrevista", SURVEY: "Encuesta", INTEREST_TEST: "Prueba de interés", PRESALE: "Preventa", OTHER: "Otro" },
  experimentStatus: { PLANNED: "Planificado", RUNNING: "En curso", DONE: "Terminado" },
  offerStatus: {
    DRAFT: "Borrador", PENDING_APPROVAL: "Pendiente de aprobación", APPROVED: "Aprobada", PUBLISHED: "Publicada", ARCHIVED: "Archivada",
  },
  approvalStatus: { PENDING: "Pendiente", APPROVED: "Aprobada", REJECTED: "Rechazada", CANCELLED: "Cancelada" },
  /** Interruptores del modo dueño único (organizations/sole-owner-policy.ts). */
  soleOwnerSwitch: {
    offers: "Ofertas y borradores de contenido", publish: "Publicar páginas",
    send: "Enviar mensajes (email o WhatsApp)", spend: "Gastar dinero (anuncios)",
  },
  /** Por qué la regla del dueño único dejó una solicitud pendiente. */
  autoSkipReason: {
    MODE_DISABLED: "Modo dueño único desactivado", NOT_SOLE_OWNER: "La organización tiene más de un miembro",
    ROLE_CANNOT_DECIDE: "El rol del miembro único no puede aprobar", NOT_COVERED: "Esta acción nunca se aprueba automáticamente",
    SWITCH_OFF: "Interruptor desactivado", NO_CONSENT: "Sin consentimiento registrado del contacto",
    CURRENCY_NOT_COP: "El importe no está en COP", AMOUNT_MISSING: "Falta el importe", NO_CAP: "Sin tope de gasto definido",
    CAP_EXCEEDED: "Supera el tope mensual de gasto", SPEND_UNKNOWN: "Gasto del mes desconocido", NO_HANDLER: "Sin efecto definido",
  },
  agentRunStatus: {
    RUNNING: "En ejecución", SUCCEEDED: "Completada", FAILED: "Fallida", BUDGET_EXCEEDED: "Límite superado",
    TIMED_OUT: "Tiempo agotado", REJECTED_POLICY: "Bloqueada por política",
  },
  experimentOutcome: { PENDING: "Pendiente", WIN: "Ganadora", LOSS: "Perdedora", INCONCLUSIVE: "No concluyente" },
  actorType: { USER: "Persona", AGENT: "Agente", SYSTEM: "Sistema" },
  workflowStatus: { PENDING: "Sin empezar", RUNNING: "Trabajando", WAITING_APPROVAL: "Esperando tu aprobación", COMPLETED: "Publicado", FAILED: "Detenido", CANCELLED: "Cancelado" },
  workflowStepStatus: { PENDING: "En espera", RUNNING: "Trabajando", WAITING_APPROVAL: "Esperando", COMPLETED: "Hecho", FAILED: "Falló", SKIPPED: "Omitido", CANCELLED: "Cancelado" },
  aiTaskClass: { BULK_TEXT: "Investigación y texto masivo", REASONING: "Estrategia y razonamiento", COPY: "Redacción comercial", IMAGE: "Imágenes", VIDEO: "Video" },
  costStatus: { CALCULATED: "Calculado", ESTIMATED: "Estimado", UNKNOWN: "Desconocido", FREE: "Sin coste" },
  salesPageStatus: { DRAFT: "Borrador", PENDING_APPROVAL: "Pendiente de aprobación", PUBLISHED: "Publicada", ARCHIVED: "Archivada" },
  sectionType: {
    HERO: "Encabezado", VALUE_PROPOSITION: "Propuesta de valor", BENEFITS: "Beneficios", FEATURES: "Características",
    DEMO: "Demostración", FAQ: "Preguntas frecuentes", PRICING: "Precio", TERMS: "Condiciones", CTA: "Llamada a la acción",
    STEPS: "Pasos", LEAD_FORM: "Formulario de captación", IMAGE: "Imagen", VIDEO: "Video", GUARANTEE: "Garantía", BONUSES: "Bonos",
    AGITATION: "Agitación", MECHANISM: "Mecanismo único", SOCIAL_PROOF: "Prueba social", URGENCY: "Urgencia", DECLINE: "Rechazo",
  },
  salesPageKind: { SALES: "Venta", OPTIN: "Captación", THANK_YOU: "Gracias", UPSELL: "Upsell", DOWNSELL: "Downsell" },
  complementaryOfferKind: { ORDER_BUMP: "Order bump", UPSELL: "Upsell", DOWNSELL: "Downsell" },
  complementaryOfferStatus: { DRAFT: "Borrador", PENDING_APPROVAL: "Pendiente de aprobación", APPROVED: "Aprobada", ARCHIVED: "Archivada" },
  contactSource: {
    MANUAL: "Manual", IMPORT: "Importación", WEB_FORM: "Formulario web", CONVERSATION: "Conversación", REFERRAL: "Referido", OTHER: "Otro",
  },
  consentPurpose: {
    DATA_PROCESSING: "Tratamiento de datos", SALES_CONTACT: "Contacto comercial",
    MARKETING_EMAIL: "Marketing por email", MARKETING_WHATSAPP: "Marketing por WhatsApp",
  },
  leadStage: {
    NEW: "Nuevo", CONTACTED: "Contactado", QUALIFIED: "Calificado", PROPOSAL: "Propuesta",
    NEGOTIATION: "Negociación", WON: "Ganado", LOST: "Perdido",
  },
  interactionType: {
    NOTE: "Nota", CALL: "Llamada", EMAIL: "Email", WHATSAPP: "WhatsApp", MEETING: "Reunión",
    CHAT: "Chat", STAGE_CHANGE: "Cambio de etapa", SYSTEM: "Sistema",
  },
  interactionDirection: { INBOUND: "Entrante", OUTBOUND: "Saliente", INTERNAL: "Interna" },
  leadTemperature: { HOT: "Caliente", WARM: "Tibio", COLD: "Frío" },
  leadIntent: { BUY_NOW: "Quiere comprar", EVALUATING: "Evaluando", INFO_ONLY: "Solo información", SUPPORT: "Soporte", UNKNOWN: "Sin señales" },
  taskStatus: { OPEN: "Abierta", DONE: "Hecha", CANCELLED: "Cancelada" },
  channel: { SIMULATOR: "Simulador", WEB_CHAT: "Chat web", WHATSAPP: "WhatsApp", EMAIL: "Email" },
  conversationStatus: { OPEN: "Abierta", ESCALATED: "Escalada a una persona", CLOSED: "Cerrada" },
  orderStatus: { PENDING: "Pendiente", CONFIRMED: "Confirmado", FULFILLED: "Entregado", CANCELLED: "Cancelado" },
  paymentStatus: { PENDING: "Pendiente", CONFIRMED: "Confirmado", FAILED: "Fallido" },
  expenseCategory: {
    ADVERTISING: "Publicidad", SOFTWARE: "Software", AI: "Inteligencia artificial", SHIPPING: "Envíos",
    PRODUCT: "Producto / inventario", FEES: "Comisiones", OTHER: "Otros",
  },
  campaignStatus: { DRAFT: "Borrador", ACTIVE: "Activa", PAUSED: "Pausada", COMPLETED: "Terminada", ARCHIVED: "Archivada" },
  campaignChannel: {
    META: "Meta (Facebook/Instagram)", GOOGLE: "Google", TIKTOK: "TikTok", EMAIL: "Email", WHATSAPP: "WhatsApp", ORGANIC: "Orgánico", OTHER: "Otro",
  },
  contentKind: { AD: "Anuncio", EMAIL: "Email", SOCIAL_POST: "Publicación social", LANDING_COPY: "Texto de landing", SMS: "SMS", OTHER: "Otro" },
  contentStatus: { DRAFT: "Borrador", APPROVED: "Aprobado", ARCHIVED: "Archivado" },
  jobStatus: { PENDING: "Pendiente", RUNNING: "En ejecución", SUCCEEDED: "Completada", FAILED: "Fallida", CANCELLED: "Cancelada" },
  salesPageFlowStatus: {
    QUEUED: "En cola", RUNNING: "En ejecución", WAITING_APPROVAL: "Esperando aprobación", SUCCEEDED: "Completado", FAILED: "Fallido", CANCELLED: "Cancelado",
  },
  salesPageFlowStep: {
    offer: "Oferta", approval: "Aprobación", funnel: "Embudo", design: "Diseño", copy: "Redacción", review: "Revisión", campaign: "Campaña", sequence: "Seguimiento", extras: "Ofertas complementarias",
  },
  adFormat: { IMAGE: "Imagen", CAROUSEL: "Carrusel", SHORT_VIDEO: "Video corto" },
  adHookAngle: { PAIN: "Dolor", CURIOSITY_MECHANISM: "Curiosidad o mecanismo", RESULT_IDENTITY: "Resultado o identidad" },
  followupPurpose: {
    ORDER_CONFIRMATION: "Confirmación del pedido", SHIPPING: "Envío", DELIVERY: "Entrega", ACTIVATION: "Activación", REVIEW: "Reseña",
    REPURCHASE: "Recompra", REFERRAL: "Referidos",
  },
  followupChannel: { EMAIL: "Email", WHATSAPP: "WhatsApp" },
  salesPageFlowStepStatus: {
    PENDING: "Pendiente", RUNNING: "En ejecución", WAITING: "Esperando aprobación", SUCCEEDED: "Completado", FAILED: "Fallido", SKIPPED: "Omitido",
  },
  integrationStatus: { NOT_CONFIGURED: "Sin configurar", CONFIGURED: "Configurada", ERROR: "Con error", DISABLED: "Desactivada" },
  integrationKind: {
    AI: "Inteligencia artificial", EMAIL: "Email", WHATSAPP: "WhatsApp y mensajería", PAYMENTS: "Pagos", ECOMMERCE: "Tienda online",
    ADS: "Publicidad", ANALYTICS: "Analítica", STORAGE: "Archivos",
  },
} as const;

export type LabelGroup = keyof typeof LABELS;

export function label<G extends LabelGroup>(group: G, value: string | null | undefined): string {
  if (!value) return "—";
  return (LABELS[group] as Record<string, string>)[value] ?? value;
}

/** Opciones para <select> a partir de un grupo de etiquetas. */
export function optionsOf<G extends LabelGroup>(group: G): { value: string; label: string }[] {
  return Object.entries(LABELS[group]).map(([value, text]) => ({ value, label: text as string }));
}
