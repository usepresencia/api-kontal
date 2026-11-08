export interface TransactionalEmail {
    to: string;
    subject: string;
    text: string;
    variables: { name: string; company_name: string; action_url: string; expires_in: string };
}
export interface IEmailTransport {
    assertReady(): void;
    send(message: TransactionalEmail): Promise<void>;
}
export const EMAIL_TRANSPORT = Symbol('IEmailTransport');
