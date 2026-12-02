module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'jsdom',
  // webpack inlines these; jest gets stand-ins
  moduleNameMapper: {
    '\\.css$': '<rootDir>/tests/stubs/empty.js',
    '\\.html$': '<rootDir>/tests/stubs/popup-html.js',
  },
};
