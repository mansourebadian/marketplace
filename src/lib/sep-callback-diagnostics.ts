const knownStates = new Set(['OK', 'CanceledByUser', 'Failed', 'SessionIsNull', 'InvalidParameters', 'MerchantIpAddressIsInvalid', 'TokenNotFound', 'TokenRequired', 'TerminalNotFound', 'MultisettlePolicyErrors']);

export function sepCallbackDiagnostics(form: FormData) {
  const fields = [...form.entries()];
  const values = (name: string) => fields.filter(([key]) => key.toLowerCase() === name).map(([, value]) => value);
  const states = values('state');
  const statuses = values('status');
  const state = states.length === 1 && typeof states[0] === 'string' && knownStates.has(states[0]) ? states[0] : states.length === 0 ? 'missing' : 'other';
  const status = statuses.length === 1 && typeof statuses[0] === 'string' && /^(?:[1-9]|1[0-2]|21)$/.test(statuses[0]) ? Number(statuses[0]) : null;
  return {
    state,
    status,
    hasReference: values('refnum').some(value => typeof value === 'string' && value.length > 0),
    hasReservationNumber: values('resnum').some(value => typeof value === 'string' && value.length > 0),
    hasTerminalId: values('terminalid').some(value => typeof value === 'string' && value.length > 0),
    duplicateFields: ['state', 'status', 'refnum', 'resnum', 'terminalid'].filter(name => values(name).length > 1),
  };
}

export function isSepDefiniteFailure(form: FormData): boolean {
  const diagnostic = sepCallbackDiagnostics(form);
  if (diagnostic.hasReference || diagnostic.duplicateFields.length) return false;
  return (diagnostic.state === 'CanceledByUser' && diagnostic.status === 1) || (diagnostic.state === 'Failed' && diagnostic.status === 3);
}
