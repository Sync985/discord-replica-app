-- CreateTable
CREATE TABLE `UserAccount` (
    `email` VARCHAR(191) NOT NULL,
    `userDescription` VARCHAR(191) NOT NULL,
    `password` VARCHAR(191) NOT NULL,
    `avatarURL` VARCHAR(191) NOT NULL,
    `discordName` VARCHAR(191) NOT NULL,
    `idTag` VARCHAR(191) NOT NULL,
    `aliases` VARCHAR(191) NOT NULL,

    PRIMARY KEY (`email`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Server` (
    `serverID` VARCHAR(191) NOT NULL,
    `serverName` VARCHAR(191) NOT NULL,
    `avatarURL` VARCHAR(191) NOT NULL,

    PRIMARY KEY (`serverID`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Role` (
    `roleID` VARCHAR(191) NOT NULL,
    `roleName` VARCHAR(191) NOT NULL,
    `serverID` VARCHAR(191) NOT NULL,
    `permissions` VARCHAR(191) NOT NULL,
    `color` VARCHAR(191) NOT NULL,

    UNIQUE INDEX `Role_roleID_serverID_key`(`roleID`, `serverID`),
    PRIMARY KEY (`roleID`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Channel` (
    `channelID` VARCHAR(191) NOT NULL,
    `channelName` VARCHAR(191) NOT NULL,
    `channelType` VARCHAR(191) NOT NULL,
    `serverID` VARCHAR(191) NOT NULL,

    PRIMARY KEY (`channelID`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `UserAccount` ADD CONSTRAINT `UserAccount_email_fkey` FOREIGN KEY (`email`) REFERENCES `UserInfo`(`email`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Role` ADD CONSTRAINT `Role_serverID_fkey` FOREIGN KEY (`serverID`) REFERENCES `Server`(`serverID`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Channel` ADD CONSTRAINT `Channel_serverID_fkey` FOREIGN KEY (`serverID`) REFERENCES `Server`(`serverID`) ON DELETE CASCADE ON UPDATE CASCADE;
