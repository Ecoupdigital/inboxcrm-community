/* eslint-disable react-refresh/only-export-components -- arquivo exporta componente + helpers; afeta so HMR */
import { useTheme } from "next-themes";
import { Toaster as Sonner, toast } from "sonner";

type ToasterProps = React.ComponentProps<typeof Sonner>;

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast card-hud group-[.toaster]:text-foreground group-[.toaster]:shadow-hover group-[.toaster]:rounded-md",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground group-[.toast]:rounded-sm",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground group-[.toast]:rounded-sm",
          success:
            "group-[.toaster]:border-[hsl(var(--success)/0.4)] group-[.toaster]:text-foreground [&>svg]:text-success",
          error:
            "group-[.toaster]:border-[hsl(var(--destructive)/0.4)] group-[.toaster]:text-foreground [&>svg]:text-destructive",
          warning:
            "group-[.toaster]:border-[hsl(var(--warning)/0.4)] group-[.toaster]:text-foreground [&>svg]:text-warning",
          info:
            "group-[.toaster]:border-[hsl(var(--info)/0.4)] group-[.toaster]:text-foreground [&>svg]:text-info",
        },
      }}
      {...props}
    />
  );
};

export { Toaster, toast };
