import { metaTemplatePageSchema, toMessageTemplate } from './meta-template.mapper.js';

const parse = (components: unknown[]) =>
    toMessageTemplate(
        metaTemplatePageSchema.parse({
            data: [
                {
                    id: '123',
                    name: 'kontal_aviso',
                    language: 'pt_BR',
                    category: 'UTILITY',
                    status: 'APPROVED',
                    components,
                },
            ],
        }).data[0],
    );

it('converte corpo, rodapé e botões do template da Meta', () => {
    const template = parse([
        { type: 'BODY', text: 'Olá {{1}}' },
        { type: 'FOOTER', text: 'Kontal' },
        {
            type: 'BUTTONS',
            buttons: [
                { type: 'QUICK_REPLY', text: 'Ok' },
                { type: 'URL', text: 'Abrir', url: 'https://kontal.test' },
                { type: 'PHONE_NUMBER', text: 'Ligar', phone_number: '+5511999999999' },
            ],
        },
    ]);
    expect(template).toMatchObject({
        id: '123',
        bodyText: 'Olá {{1}}',
        footerText: 'Kontal',
        headerFormat: null,
        requiresExtraParameters: false,
        buttons: [
            { type: 'QUICK_REPLY', text: 'Ok' },
            { type: 'URL', text: 'Abrir', url: 'https://kontal.test' },
            { type: 'PHONE_NUMBER', text: 'Ligar', phoneNumber: '+5511999999999' },
        ],
    });
});

it('guarda o formato e o texto do cabeçalho', () => {
    expect(parse([{ type: 'HEADER', format: 'TEXT', text: 'Aviso' }])).toMatchObject({
        headerFormat: 'TEXT',
        headerText: 'Aviso',
        requiresExtraParameters: false,
    });
});

it('marca como parâmetro extra o cabeçalho de mídia, componentes desconhecidos e botões não suportados', () => {
    expect(parse([{ type: 'HEADER', format: 'IMAGE' }]).requiresExtraParameters).toBe(true);
    expect(parse([{ type: 'LIMITED_TIME_OFFER' }]).requiresExtraParameters).toBe(true);
    const otp = parse([{ type: 'BUTTONS', buttons: [{ type: 'OTP', text: 'Copiar' }] }]);
    expect(otp.requiresExtraParameters).toBe(true);
    expect(otp.buttons).toEqual([]);
});
