CREATE TABLE [dbo].[SepPaymentAttempt] (
    [id] NVARCHAR(36) NOT NULL,
    [requestId] NVARCHAR(36) NOT NULL,
    [businessId] NVARCHAR(36) NOT NULL,
    [customerId] NVARCHAR(1000),
    [reservationId] NVARCHAR(36),
    [amountToman] INT NOT NULL,
    [terminalId] NVARCHAR(15) NOT NULL,
    [status] NVARCHAR(24) NOT NULL,
    [reference] NVARCHAR(100),
    [saleId] NVARCHAR(36),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [SepPaymentAttempt_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [updatedAt] DATETIME2 NOT NULL,
    CONSTRAINT [SepPaymentAttempt_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [SepPaymentAttempt_requestId_key] UNIQUE NONCLUSTERED ([requestId])
);

CREATE UNIQUE INDEX [SepPaymentAttempt_reference_key] ON [dbo].[SepPaymentAttempt]([reference]) WHERE [reference] IS NOT NULL;
CREATE INDEX [SepPaymentAttempt_businessId_createdAt_idx] ON [dbo].[SepPaymentAttempt]([businessId], [createdAt]);
