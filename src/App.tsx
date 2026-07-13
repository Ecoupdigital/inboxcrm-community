import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@/contexts/AuthContext";
import { OrganizationProvider } from "@/contexts/OrganizationContext";
import { ImportProvider } from "@/contexts/ImportContext";
import { ImportProgressWidget } from "@/components/channels/ImportProgressWidget";
import ErrorBoundary from "@/components/shared/ErrorBoundary";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { AdminRoute } from "@/components/auth/AdminRoute";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 5 * 60 * 1000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const Index = lazy(() => import("./pages/Index"));
const Login = lazy(() => import("./pages/Login"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const PrivacyPolicy = lazy(() => import("./pages/legal/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./pages/legal/TermsOfService"));
const DataDeletion = lazy(() => import("./pages/legal/DataDeletion"));
const AuthAccept = lazy(() => import("./pages/auth/Accept"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword"));
const Dashboard = lazy(() => import("./pages/app/Dashboard"));
const Inbox = lazy(() => import("./pages/app/Inbox"));
const CRM = lazy(() => import("./pages/app/CRM"));
const Contacts = lazy(() => import("./pages/app/Contacts"));
const ContactDetail = lazy(() => import("./pages/app/ContactDetail"));
const Campaigns = lazy(() => import("./pages/app/Campaigns"));
const Channels = lazy(() => import("./pages/app/Channels"));
const Pipelines = lazy(() => import("./pages/app/Pipelines"));
const Settings = lazy(() => import("./pages/app/Settings"));
const InstagramCallback = lazy(() => import("./pages/app/InstagramCallback"));
const WhatsAppCloudCallback = lazy(() => import("./pages/WhatsAppCloudCallback"));
const Automations = lazy(() => import("./pages/app/Automations"));
const AISettings = lazy(() => import("./pages/app/AISettings"));
const ApiKeys = lazy(() => import("./pages/app/ApiKeys"));
const AIHub = lazy(() => import("./pages/app/AIHub"));
const KnowledgeBase = lazy(() => import("./pages/app/KnowledgeBase"));
const AITools = lazy(() => import("./pages/app/AITools"));
const CustomToolsBuilder = lazy(() => import("./pages/app/CustomToolsBuilder"));
const MessageTemplates = lazy(() => import("./pages/app/MessageTemplates"));
const Activities = lazy(() => import("./pages/app/Activities"));
const Tasks = lazy(() => import("./pages/app/Tasks"));
const Boosts = lazy(() => import("./pages/app/Boosts"));
const SlaMetrics = lazy(() => import("./pages/app/SlaMetrics"));
const AttendanceMonitoring = lazy(() => import("./pages/app/AttendanceMonitoring"));
const WhatsAppCloudTemplates = lazy(() => import("./pages/app/WhatsAppCloudTemplates"));
const WhatsAppCloudTemplateBuilder = lazy(() => import("./pages/app/WhatsAppCloudTemplateBuilder"));
const GupshupTemplates = lazy(() => import("./pages/app/GupshupTemplates"));
const GupshupTemplateBuilder = lazy(() => import("./pages/app/GupshupTemplateBuilder"));
const NotFound = lazy(() => import("./pages/NotFound"));

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem={false}
          disableTransitionOnChange
        >
          <AuthProvider>
            <OrganizationProvider>
              <ImportProvider>
                <ImportProgressWidget />
                <BrowserRouter>
                  <Toaster />
                  <Sonner />
                  <Suspense
                    fallback={
                      <div className="fixed inset-0 flex flex-col items-center justify-center bg-background text-foreground z-[9999]">
                        <div className="flex flex-col items-center gap-6">
                          <div className="h-12 w-12 animate-spin rounded-full border-2 border-primary border-t-transparent shadow-primary" />
                          <p className="font-mono text-sm text-muted-foreground tracking-tight animate-pulse">
                            &gt; iniciando sistema...
                          </p>
                        </div>
                      </div>
                    }
                  >
                    <Routes>
                      <Route path="/" element={<Index />} />
                      <Route path="/login" element={<Login />} />
                      <Route path="/signup" element={<Navigate to="/login" replace />} />
                      <Route path="/forgot-password" element={<ForgotPassword />} />
                      <Route path="/privacy" element={<PrivacyPolicy />} />
                      <Route path="/terms" element={<TermsOfService />} />
                      <Route path="/data-deletion" element={<DataDeletion />} />
                      <Route path="/auth/accept" element={<AuthAccept />} />
                      <Route path="/auth/reset" element={<ResetPassword />} />

                      <Route path="/app" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                      <Route path="/app/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                      <Route path="/app/inbox" element={<ProtectedRoute><Inbox /></ProtectedRoute>} />
                      <Route path="/app/crm" element={<ProtectedRoute><CRM /></ProtectedRoute>} />
                      <Route path="/app/contacts" element={<ProtectedRoute><Contacts /></ProtectedRoute>} />
                      <Route path="/app/contacts/:id" element={<ProtectedRoute><ContactDetail /></ProtectedRoute>} />
                      <Route path="/app/campaigns" element={<ProtectedRoute><Campaigns /></ProtectedRoute>} />
                      <Route path="/app/ai-hub" element={<ProtectedRoute><AIHub /></ProtectedRoute>} />
                      <Route path="/app/knowledge-base" element={<ProtectedRoute><KnowledgeBase /></ProtectedRoute>} />
                      <Route path="/app/ai-tools" element={<ProtectedRoute><AITools /></ProtectedRoute>} />
                      <Route path="/app/ai-tools/builder" element={<ProtectedRoute><CustomToolsBuilder /></ProtectedRoute>} />
                      <Route path="/app/message-templates" element={<ProtectedRoute><MessageTemplates /></ProtectedRoute>} />
                      <Route path="/app/activities" element={<ProtectedRoute><Activities /></ProtectedRoute>} />
                      <Route path="/app/tasks" element={<ProtectedRoute><Tasks /></ProtectedRoute>} />
                      <Route path="/app/boosts" element={<ProtectedRoute><Boosts /></ProtectedRoute>} />
                      <Route path="/app/sla-metrics" element={<ProtectedRoute><SlaMetrics /></ProtectedRoute>} />
                      <Route path="/instagram/callback" element={<ProtectedRoute><InstagramCallback /></ProtectedRoute>} />
                      <Route path="/whatsapp-cloud/callback" element={<ProtectedRoute><WhatsAppCloudCallback /></ProtectedRoute>} />

                      <Route path="/app/channels/whatsapp-cloud/:channelId/templates" element={<ProtectedRoute><WhatsAppCloudTemplates /></ProtectedRoute>} />
                      <Route path="/app/channels/whatsapp-cloud/:channelId/templates/new" element={<ProtectedRoute><WhatsAppCloudTemplateBuilder /></ProtectedRoute>} />
                      <Route path="/app/channels/whatsapp-cloud/:channelId/templates/edit/:templateId" element={<ProtectedRoute><WhatsAppCloudTemplateBuilder /></ProtectedRoute>} />
                      <Route path="/app/channels/whatsapp-cloud/:channelId/templates/duplicate/:duplicateTemplateId" element={<ProtectedRoute><WhatsAppCloudTemplateBuilder /></ProtectedRoute>} />
                      <Route path="/app/channels/whatsapp-gupshup/:channelId/templates" element={<ProtectedRoute><GupshupTemplates /></ProtectedRoute>} />
                      <Route path="/app/channels/whatsapp-gupshup/:channelId/templates/new" element={<ProtectedRoute><GupshupTemplateBuilder /></ProtectedRoute>} />
                      <Route path="/app/channels/whatsapp-gupshup/:channelId/templates/duplicate/:duplicateTemplateId" element={<ProtectedRoute><GupshupTemplateBuilder /></ProtectedRoute>} />

                      <Route path="/app/settings" element={<AdminRoute><Settings /></AdminRoute>} />
                      <Route path="/app/settings/:section" element={<AdminRoute><Settings /></AdminRoute>} />
                      <Route path="/app/channels" element={<AdminRoute><Channels /></AdminRoute>} />
                      <Route path="/app/automations" element={<AdminRoute><Automations /></AdminRoute>} />
                      <Route path="/app/automations/:automationId" element={<AdminRoute><Automations /></AdminRoute>} />
                      <Route path="/app/pipelines" element={<AdminRoute><Pipelines /></AdminRoute>} />
                      <Route path="/app/ai-settings" element={<AdminRoute><AISettings /></AdminRoute>} />
                      <Route path="/app/api-keys" element={<AdminRoute><ApiKeys /></AdminRoute>} />
                      <Route path="/app/settings/attendance/monitoring" element={<AdminRoute><AttendanceMonitoring /></AdminRoute>} />

                      <Route path="*" element={<NotFound />} />
                    </Routes>
                  </Suspense>
                </BrowserRouter>
              </ImportProvider>
            </OrganizationProvider>
          </AuthProvider>
        </ThemeProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
