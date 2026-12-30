export function ThemeStyles({ css }: { css: string }) {
  return (
    <style
      id="theme-styles"
      // oxlint-disable-next-line react/no-danger -- css is generated from validated theme variables
      dangerouslySetInnerHTML={{ __html: css }}
    />
  );
}
