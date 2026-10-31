// Contratos de las integraciones externas. Los módulos de negocio dependen de estas interfaces,
// nunca de un SDK concreto, para poder cambiar de proveedor sin tocar la lógica.
//
// Etapa actual: solo existen los contratos. Ningún adaptador real está implementado, así que la
// aplicación no envía emails ni mensajes, no cobra y no sincroniza tiendas. Ver docs/INTEGRATIONS.md.
//
// Reglas para cualquier adaptador futuro:
// - Los secretos se leen de variables de entorno en el servidor; nunca se guardan en la base de datos
//   ni se devuelven a la interfaz (Integration.settings solo admite configuración no secreta).
// - Toda acción con efecto externo (enviar, cobrar, publicar) pasa por una aprobación humana cuando
//   su nivel de riesgo es 3, y queda en el registro de auditoría.
// - Las respuestas de terceros son datos no confiables: se validan con Zod antes de usarlas.

export interface ExternalResult {
  ok: boolean;
  /** Identificador asignado por el proveedor externo, si lo hay. */
  externalId?: string;
  /** Mensaje de error sin datos sensibles. */
  error?: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Debe existir consentimiento registrado del destinatario para comunicaciones comerciales. */
  consentRecordedAt: Date;
}

export interface EmailSender {
  readonly provider: string;
  send(message: EmailMessage): Promise<ExternalResult>;
}

export interface OutboundChatMessage {
  /** Número en formato E.164 o identificador del canal. */
  to: string;
  text: string;
  consentRecordedAt: Date;
}

export interface InboundChatMessage {
  from: string;
  text: string;
  receivedAt: Date;
  externalId: string;
}

export interface MessagingChannel {
  readonly provider: string;
  send(message: OutboundChatMessage): Promise<ExternalResult>;
  /** Valida la firma de un webhook entrante y devuelve el mensaje normalizado (o null si no es válido). */
  parseWebhook(headers: Headers, rawBody: string): Promise<InboundChatMessage | null>;
}

export interface PaymentLinkRequest {
  orderId: string;
  /** Importe como cadena decimal en la moneda indicada (sin flotantes). */
  amount: string;
  currency: string;
  description: string;
}

export interface PaymentEvent {
  externalId: string;
  orderId: string;
  status: "PAID" | "FAILED" | "REFUNDED";
  amount: string;
  currency: string;
  occurredAt: Date;
}

export interface PaymentGateway {
  readonly provider: string;
  createPaymentLink(request: PaymentLinkRequest): Promise<ExternalResult & { url?: string }>;
  parseWebhook(headers: Headers, rawBody: string): Promise<PaymentEvent | null>;
}

export interface ExternalProduct {
  externalId: string;
  name: string;
  price: string;
  currency: string;
  sku?: string;
}

export interface EcommerceConnector {
  readonly provider: string;
  /** Solo lectura: importar catálogo y pedidos; no modifica la tienda. */
  listProducts(cursor?: string): Promise<{ items: ExternalProduct[]; nextCursor?: string }>;
}

export interface StoredFile {
  key: string;
  contentType: string;
  size: number;
}

export interface FileStorage {
  readonly provider: string;
  /** Nunca sobrescribe: si la clave ya existe, falla. */
  put(key: string, body: Uint8Array, contentType: string): Promise<StoredFile>;
  /** Contenido del archivo, o null si no existe. */
  read(key: string): Promise<Uint8Array | null>;
  /** URL temporal de lectura (adaptadores en la nube). El local no la ofrece: se sirve por /api/archivos/<id>. */
  signedUrl?(key: string, expiresInSeconds: number): Promise<string>;
  /** Idempotente: borrar una clave inexistente no es un error. */
  delete(key: string): Promise<void>;
}

export interface AnalyticsEvent {
  name: string;
  occurredAt: Date;
  /** Sin datos personales: solo identificadores internos y propiedades agregables. */
  properties: Record<string, string | number | boolean>;
}

export interface AnalyticsSink {
  readonly provider: string;
  track(event: AnalyticsEvent): Promise<void>;
}
