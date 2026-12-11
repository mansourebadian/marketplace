ALTER TABLE [dbo].[Business] ADD [depositPercent] INT NULL;
EXEC(N'ALTER TABLE [dbo].[Business] ADD CONSTRAINT [Business_depositPercent_check] CHECK ([depositPercent] IS NULL OR [depositPercent] BETWEEN 1 AND 100)');
