import { Injectable } from '@nestjs/common';

type Listener = (companyId: string) => Promise<unknown>;

/** Avisos de mudança na conexão do banco, de qualquer banco, para quem precisa reagir sem depender do módulo dele. */
@Injectable()
export class BankConnectionHooks {
    private readonly feeAccountListeners: Listener[] = [];

    /** Registra quem deve ser chamado quando uma conta de tarifas passa a valer. */
    onFeeAccountSet(listener: Listener): void {
        this.feeAccountListeners.push(listener);
    }

    /** Chama os ouvintes; a falha de um não impede os outros nem quem avisou. */
    async feeAccountSet(companyId: string): Promise<void> {
        for (const listener of this.feeAccountListeners)
            await listener(companyId).catch(() => undefined);
    }
}
