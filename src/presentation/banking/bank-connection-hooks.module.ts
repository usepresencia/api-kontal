import { Module } from '@nestjs/common';
import { BankConnectionHooks } from '@/application/banking/bank-connection-hooks.js';

/** Avisos de conexão bancária, num módulo à parte para o Asaas e a conciliação compartilharem sem ciclo. */
@Module({ providers: [BankConnectionHooks], exports: [BankConnectionHooks] })
export class BankConnectionHooksModule {}
