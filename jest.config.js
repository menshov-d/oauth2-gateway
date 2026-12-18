/** @type {import('jest').Config} */
module.exports = {
    testEnvironment: 'node',
    roots: ['<rootDir>/tests'],
    testMatch: ['**/*.test.ts'],
    // Переменные окружения должны быть установлены до импорта модулей приложения.
    setupFiles: ['<rootDir>/tests/jest.env.ts'],
    setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
    transform: {
        '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }],
    },
    // Тесты работают с общей БД, поэтому выполняем их последовательно.
    maxWorkers: 1,
    clearMocks: true,
    verbose: true,
};
