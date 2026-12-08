export function reconcileSelection(state, ledger, resetSelection) {
    const prevCmdIds = new Set(state.selectedCommandIds);
    const prevClaimIds = new Set(state.selectedClaimIds);
    const knownCmdIds = new Set((state.ledger?.commands || []).map(c => c.id));
    state.ledger = ledger;

    if (resetSelection || !state.userTouchedSelection) {
      state.selectedCommandIds = new Set();
      const hasVerif = ledger.commands.some(c => c.isVerification);
      for (const cmd of ledger.commands) {
        if (!hasVerif || cmd.isVerification || cmd.verdict === "failed") {
          state.selectedCommandIds.add(cmd.id);
        }
      }
      state.selectedClaimIds = new Set(
        ledger.claims.filter(c => c.status !== "confirmed").map(c => c.id),
      );
      state.userTouchedSelection = false;
    } else {
      const validCmdIds = new Set(ledger.commands.map(c => c.id));
      const nextCmdSel = new Set();
      for (const id of prevCmdIds) {
        if (validCmdIds.has(id)) nextCmdSel.add(id);
      }
      // Auto-select newly arrived verification commands while keeping user's manual choices.
      for (const cmd of ledger.commands) {
        if (!knownCmdIds.has(cmd.id) && (cmd.isVerification || cmd.verdict === "failed")) {
          nextCmdSel.add(cmd.id);
        }
      }
      state.selectedCommandIds = nextCmdSel;

      const validClaimIds = new Set(ledger.claims.map(c => c.id));
      const nextClaimSel = new Set();
      for (const id of prevClaimIds) {
        if (validClaimIds.has(id)) nextClaimSel.add(id);
      }
      state.selectedClaimIds = nextClaimSel;
    }
  }
