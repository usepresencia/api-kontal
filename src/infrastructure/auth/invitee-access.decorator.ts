import { SetMetadata } from '@nestjs/common';

export const INVITEE_ACCESS = 'inviteeAccess';
/** Permite apenas o onboarding para quem recebeu um convite válido, sem acesso aos dados da empresa. */
export const InviteeAccess = () => SetMetadata(INVITEE_ACCESS, true);
