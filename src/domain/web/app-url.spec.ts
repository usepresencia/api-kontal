import { appUrl } from './app-url.js';

it('junta o caminho ao endereço do app sem perder o caminho do próprio endereço', () => {
    expect(appUrl('https://kontal.test', '/convites/tok')).toBe('https://kontal.test/convites/tok');
    expect(appUrl('https://x.test/app/', '/convites/tok')).toBe('https://x.test/app/convites/tok');
    expect(appUrl('https://x.test/app', 'meu-perfil?secao=notificacoes')).toBe(
        'https://x.test/app/meu-perfil?secao=notificacoes',
    );
});
