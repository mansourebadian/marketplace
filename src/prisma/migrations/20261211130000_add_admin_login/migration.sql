CREATE TABLE [dbo].[AdminLoginChallenge] (
    [id] NVARCHAR(64) NOT NULL,
    [emailHash] NVARCHAR(64) NOT NULL,
    [phone1Hash] NVARCHAR(64) NOT NULL,
    [phone2Hash] NVARCHAR(64) NOT NULL,
    [attempts] INT NOT NULL CONSTRAINT [AdminLoginChallenge_attempts_df] DEFAULT 0,
    [delivered] BIT NOT NULL CONSTRAINT [AdminLoginChallenge_delivered_df] DEFAULT 0,
    [consumedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AdminLoginChallenge_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [expiresAt] DATETIME2 NOT NULL,
    CONSTRAINT [AdminLoginChallenge_pkey] PRIMARY KEY CLUSTERED ([id])
);
CREATE INDEX [AdminLoginChallenge_createdAt_idx] ON [dbo].[AdminLoginChallenge]([createdAt]);
CREATE TABLE [dbo].[AdminSession] (
    [tokenHash] NVARCHAR(64) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    CONSTRAINT [AdminSession_pkey] PRIMARY KEY CLUSTERED ([tokenHash])
);
