export interface ConfirmStep {
  operation: 'VERIFY_EMAIL' | 'VERIFY_AND_CHANGE_EMAIL' | 'RECOVER_EMAIL';
  title: string;
  body(email: string | null | undefined): string;
  button: string;
  working: string;
  doneTitle: string;
  doneBody(email: string | null | undefined): string;
}
export function confirmStep(mode: string | null | undefined): ConfirmStep | null;
export function matchesOperation(mode: string | null | undefined, operation: string): boolean;
