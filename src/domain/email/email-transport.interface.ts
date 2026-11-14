export interface TransactionalEmail {
    to: string;
    subject: string;
    text: string;
    variables: Record<string, string>;
    category?: 'invitation' | 'notification';
    /** Cabeçalhos extras, como `List-Unsubscribe`. */
    headers?: Record<string, string>;
}
export interface IEmailTransport {
    assertReady(): void;
    send(message: TransactionalEmail): Promise<void>;
}
export const EMAIL_TRANSPORT = Symbol('IEmailTransport');
