declare global {
  interface Window { rumbleRowAssets?: Record<string, string> }
}

// The offline build has an inline asset table. Normal web builds fetch on demand.
export const asset = (file: string) => window.rumbleRowAssets?.[file] ?? import.meta.env.BASE_URL + file
