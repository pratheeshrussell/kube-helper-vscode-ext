import { randomBytes } from 'crypto';

export class Utils {
    public static getNonce(): string {
        return randomBytes(16).toString('hex');
    }
}
