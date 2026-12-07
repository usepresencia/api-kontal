import type { EvolutionTemplateMessage } from '@/domain/whatsapp/whatsapp-template.js';

/** Marca invisível que fecha, sem aparecer, o negrito que a Evolution põe em volta dos botões. */
const INVISIBLE_MARK = '‎';

/** Título e restante do texto: o cabeçalho, ou a primeira linha do corpo, é o título. */
function split(message: EvolutionTemplateMessage): { title: string; rest: string } {
    const lines = [message.header, message.body]
        .filter((part): part is string => !!part?.trim())
        .join('\n')
        .replace(/^\s*\n/, '')
        .split('\n');
    return { title: lines[0].trim(), rest: lines.slice(1).join('\n').trimEnd() };
}

/** Texto da mensagem sem botões: o título em negrito, o corpo logo abaixo e o rodapé por último. */
export function evolutionPlainText(message: EvolutionTemplateMessage): string {
    const { title, rest } = split(message);
    const text = rest ? `*${title}*\n${rest}` : `*${title}*`;
    return message.footer ? `${text}\n\n${message.footer}` : text;
}

/**
 * Título da mensagem com botões. A Evolution envolve o título inteiro em asteriscos, e o negrito
 * do WhatsApp não atravessa linhas: o primeiro asterisco fecha ao fim da primeira linha e o último
 * fecha sobre a marca invisível, para nenhum aparecer solto.
 */
export function evolutionButtonsTitle(message: EvolutionTemplateMessage): string {
    const { title, rest } = split(message);
    return rest ? `${title}*\n${rest} *${INVISIBLE_MARK}` : title;
}
