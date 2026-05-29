export type Input = {
  cart: {
    buyerIdentity?: {
      customer?: {
        id: string;
        status?: { value?: string | null } | null;
        hasCountedOrder?: { value?: string | null } | null;
        firstOrderId?: { value?: string | null } | null;
      } | null;
    } | null;
  };
};

export type FunctionRunResult = {
  errors: Array<{
    localizedMessage: string;
    target: string;
  }>;
};
