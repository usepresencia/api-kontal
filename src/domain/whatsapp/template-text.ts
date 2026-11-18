import { DomainError } from '@/domain/errors/domain-error.js';
import { ErrorCode } from '@/domain/errors/error-codes.js';
import { appUrl } from '@/domain/web/app-url.js';
import type { TemplateButton, TemplateVariable, VariableField } from './template-types.js';

export function templateNamespace(companyId: string): string {
    return `kontal_${companyId.replaceAll('-', '')}_`;
}
export function templateVariables(body: string): number[] {
    return [...new Set([...body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1])))].sort(
        (a, b) => a - b,
    );
}
/** Indica se o botão é de URL com variável, preenchida no envio. */
export const isDynamicUrl = (button: TemplateButton) =>
    button.type === 'URL' && /\{\{\d+\}\}/.test(button.url ?? '');

/** URL do botão de site: o endereço do app com a variável preenchida pelo link mapeado. */
export function appLinkUrl(webUrl: string): string {
    return appUrl(webUrl, '{{1}}');
}

/** Template não preenchível no envio, com o motivo em português para o histórico. */
export class TemplateFillError extends DomainError {
    constructor(message: string) {
        super(ErrorCode.TEMPLATE_UNFILLED, message);
        this.name = 'TemplateFillError';
    }
}

/** Nome do template sem o prefixo da empresa usado na Meta. */
export function templateDisplayName(name: string): string {
    return name.replace(/^kontal_[0-9a-f]{32}_/, '');
}

/** Texto fixo da variável, ou o campo que a preenche; null se não há de onde vir. */
export function variableOrigin(
    variable: TemplateVariable | undefined,
): VariableField | { fixed: string } | null {
    if (!variable || variable.source === 'MANUAL') return null;
    if (variable.source === 'FIXED') {
        const fixed = variable.value?.trim();
        return fixed ? { fixed } : null;
    }
    return variable.source;
}
