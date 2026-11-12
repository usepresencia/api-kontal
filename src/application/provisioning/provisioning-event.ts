import type {
    IProvisioningRepository,
    ProvisioningRecord,
} from '@/domain/repositories/provisioning.repository.interface.js';

/** Indica se o evento já foi concluído, para que ele não seja processado duas vezes. */
export async function wasProcessed(
    provisioning: IProvisioningRepository,
    eventId: string,
): Promise<boolean> {
    return (await provisioning.findById(eventId))?.status === 'DONE';
}

/** Executa o trabalho e grava o evento como concluído; em falha, grava o erro e o relança. */
export async function runRecorded(
    provisioning: IProvisioningRepository,
    record: Omit<ProvisioningRecord, 'status' | 'error'>,
    work: () => Promise<void>,
): Promise<void> {
    try {
        await work();
        await provisioning.save({ ...record, status: 'DONE', error: null });
    } catch (error) {
        await provisioning
            .save({
                ...record,
                status: 'FAILED',
                error: error instanceof Error ? error.message : 'Erro desconhecido',
            })
            .catch(() => undefined);
        throw error;
    }
}
