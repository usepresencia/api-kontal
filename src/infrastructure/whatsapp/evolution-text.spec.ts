import { describe, expect, it } from 'vitest';
import type { EvolutionTemplateMessage } from '@/domain/whatsapp/whatsapp-template.js';
import { evolutionButtonsTitle, evolutionPlainText } from './evolution-text.js';

const message = (body: string, header: string | null = null, footer: string | null = null) =>
    ({ templateId: 't', body, header, footer, buttons: [] }) as EvolutionTemplateMessage;

const BODY = 'Olá, Ana!\nSegue o lembrete:\n\n• *Valor:* _R$ 1,00_\n\n_Obrigado._';

describe('texto da mensagem sem botões', () => {
    it('põe só a primeira linha em negrito, com o corpo logo abaixo', () => {
        expect(evolutionPlainText(message(BODY))).toBe(
            '*Olá, Ana!*\nSegue o lembrete:\n\n• *Valor:* _R$ 1,00_\n\n_Obrigado._',
        );
    });

    it('o cabeçalho é o título e o rodapé fica por último', () => {
        expect(evolutionPlainText(message('Corpo', 'Título', 'Fim'))).toBe(
            '*Título*\nCorpo\n\nFim',
        );
    });
});

describe('título da mensagem com botões', () => {
    it('fecha o negrito da Evolution na primeira linha e sobre a marca invisível no fim', () => {
        const title = evolutionButtonsTitle(message(BODY));
        expect(`*${title}*`).toBe(
            '*Olá, Ana!*\nSegue o lembrete:\n\n• *Valor:* _R$ 1,00_\n\n_Obrigado._ *‎*',
        );
    });

    it('texto de uma linha vai inteiro, em negrito pela própria Evolution', () => {
        expect(evolutionButtonsTitle(message('Olá, Ana!'))).toBe('Olá, Ana!');
    });
});
