ALTER TABLE [dbo].[User] ADD [isActive] BIT NOT NULL CONSTRAINT [User_isActive_df] DEFAULT 1;
ALTER TABLE [dbo].[Business] ADD [isActive] BIT NOT NULL CONSTRAINT [Business_isActive_df] DEFAULT 1;
