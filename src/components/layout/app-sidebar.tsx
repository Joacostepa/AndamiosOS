"use client";

import { useRef, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { navegacionPara } from "@/lib/constants/navigation";
import { puedeAbrir } from "@/lib/auth/acceso";
import { useAcceso } from "@/components/providers/acceso-provider";
import { usePendientesDeParte } from "@/hooks/use-jornadas";
import { useCuentaBandeja } from "@/hooks/use-clientes-whatsapp";
import { useCajonAsistente } from "@/components/asistente/cajon";
import { CORAL } from "@/lib/tablero/colores";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  useSidebar,
} from "@/components/ui/sidebar";

export function AppSidebar() {
  // El menú sale de los permisos de quien entra, con las mismas funciones que usa el proxy
  // para bloquear rutas: un menú que ofrece una pantalla que después rebota es peor que no
  // ofrecerla.
  const acceso = useAcceso();
  const navigation = navegacionPara(acceso);
  const pathname = usePathname();
  // El contador sólo para quien ve Partes: para el resto sería un 403 cada cinco minutos.
  const { data: pendientesPartes } = usePendientesDeParte(puedeAbrir(acceso, "/partes"));
  // «Bandeja» con el número de «Te necesitan» (rediseño de Comercial, etapa 5), sólo para quien
  // la atiende.
  const necesitan = useCuentaBandeja(puedeAbrir(acceso, "/comercial/clientes"));
  // «Asistente» abre el cajón en la compu; en el celular, la pantalla completa (decisión 9).
  const cajon = useCajonAsistente();
  const { setOpen, isMobile } = useSidebar();
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleMouseEnter = useCallback(() => {
    if (isMobile) return;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setOpen(true), 150);
  }, [setOpen, isMobile]);

  const handleMouseLeave = useCallback(() => {
    if (isMobile) return;
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setOpen(false), 300);
  }, [setOpen, isMobile]);

  return (
    <Sidebar
      collapsible="icon"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <SidebarHeader className="border-b border-sidebar-border px-2 py-4">
        <Link href="/" className="flex items-center gap-2 overflow-hidden">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground font-bold text-sm">
            A
          </span>
          <span className="text-xl font-bold tracking-tight truncate group-data-[collapsible=icon]:hidden">
            Andamios<span className="text-primary">OS</span>
          </span>
        </Link>
      </SidebarHeader>
      <SidebarContent>
        {navigation.map((group, i) => (
          <SidebarGroup key={i}>
            {group.label && (
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            )}
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  // Un ítem que cuelga de otro (/permisos-via-publica/seguimiento) se queda con
                  // la marca: el de arriba no se pinta también.
                  const isActive =
                    pathname === item.href ||
                    (item.href !== "/" &&
                      pathname.startsWith(item.href) &&
                      !group.items.some((o) => o.href.length > item.href.length && o.href.startsWith(item.href) && pathname.startsWith(o.href)));
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={
                          <Link
                            href={item.subItems ? item.subItems[0].href : item.href}
                            onClick={item.href === "/comercial/asistente" && !isMobile && cajon.disponible ? (e) => { e.preventDefault(); cajon.abrir(); } : undefined}
                          />
                        }
                        isActive={isActive}
                        tooltip={item.title}
                        className={cn(
                          isActive && "bg-sidebar-accent text-primary"
                        )}
                      >
                        <item.icon className="h-4 w-4" />
                        <span>{item.title}</span>
                        {/* Cuenta lo que FALTA, no lo que hay, así llega a cero al
                            terminar la mañana. Hoy nadie carga partes a diario: la app
                            tiene que ser la que avise, o el hábito no se forma. */}
                        {item.href === "/comercial/clientes" && !!necesitan && (
                          <span
                            className="ml-auto rounded-full px-1.5 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: CORAL }}
                            title={`${necesitan} charla(s) te necesitan`}
                          >
                            {necesitan}
                          </span>
                        )}
                        {item.href === "/partes" && !!pendientesPartes && (
                          <span
                            className="ml-auto rounded-full px-1.5 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: CORAL }}
                            title={`${pendientesPartes} jornada(s) sin parte cargado`}
                          >
                            {pendientesPartes}
                          </span>
                        )}
                      </SidebarMenuButton>
                      {item.subItems && isActive && (
                        <SidebarMenuSub>
                          {item.subItems.map((sub) => {
                            const isSubActive = pathname === sub.href;
                            return (
                              <SidebarMenuSubItem key={sub.href}>
                                <SidebarMenuSubButton
                                  render={<Link href={sub.href} />}
                                  isActive={isSubActive}
                                >
                                  <span>{sub.title}</span>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            );
                          })}
                        </SidebarMenuSub>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </Sidebar>
  );
}
