function pending(feature: string, method: string): Promise<never> {
  return Promise.reject(
    new Error(
      `D1 ${feature} repository.${method} is not implemented. The feature branch adds the SQL in its migration range.`,
    ),
  );
}

export function pendingMethod(
  feature: string,
  method: string,
): () => Promise<never> {
  return () => pending(feature, method);
}
