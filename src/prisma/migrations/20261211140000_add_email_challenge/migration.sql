CREATE TABLE [dbo].[EmailChallenge] (
    [id] NVARCHAR(64) NOT NULL,
    [email] NVARCHAR(320) NOT NULL,
    [codeHash] NVARCHAR(64) NOT NULL,
    [requestKey] NVARCHAR(64) NOT NULL,
    [flow] NVARCHAR(16) NOT NULL,
    [callbackUrl] NVARCHAR(2048) NOT NULL,
    [attempts] INT NOT NULL CONSTRAINT [EmailChallenge_attempts_df] DEFAULT 0,
    [delivered] BIT NOT NULL CONSTRAINT [EmailChallenge_delivered_df] DEFAULT 0,
    [consumedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [EmailChallenge_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [expiresAt] DATETIME2 NOT NULL,
    CONSTRAINT [EmailChallenge_pkey] PRIMARY KEY CLUSTERED ([id])
);
CREATE INDEX [EmailChallenge_email_createdAt_idx] ON [dbo].[EmailChallenge]([email], [createdAt]);
CREATE INDEX [EmailChallenge_requestKey_createdAt_idx] ON [dbo].[EmailChallenge]([requestKey], [createdAt]);
