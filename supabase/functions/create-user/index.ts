import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0'
import { getCorsHeaders } from '../_shared/cors.ts'
import { sanitizeError } from '../_shared/sanitize-error.ts'

serve(async (req) => {
  const corsH = getCorsHeaders(req.headers.get('origin'))

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsH })
  }

  try {
    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    )

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      {
        global: {
          headers: {
            Authorization: req.headers.get('Authorization')!,
          },
        },
      }
    )

    const {
      data: { user: currentUser },
      error: userError,
    } = await supabase.auth.getUser()

    if (userError || !currentUser) {
      throw new Error('Unauthorized')
    }

    const { email, password, role, custom_role_id, org_id } = await req.json()

    if (!email || !password) {
      throw new Error('Email and password are required')
    }

    // Determine target org: use explicit org_id or fall back to user's membership
    let targetOrgId = org_id
    let hasPermission = false
    let callerIsSuperAdmin = false
    let callerRole: string | null = null

    if (targetOrgId) {
      // Check if user is super admin (can create in any org)
      const { data: superAdmin } = await supabaseAdmin
        .from('super_admins_crmecoup')
        .select('id')
        .eq('user_id', currentUser.id)
        .eq('is_active', true)
        .maybeSingle()

      if (superAdmin) {
        hasPermission = true
        callerIsSuperAdmin = true
      } else {
        // Check membership in target org
        const { data: membership } = await supabaseAdmin
          .from('memberships_crmecoup')
          .select('role')
          .eq('user_id', currentUser.id)
          .eq('org_id', targetOrgId)
          .maybeSingle()

        callerRole = membership?.role ?? null
        // Boolean(): sem isso, membership null tornava hasPermission=null (boolean|null).
        // Runtime ja negava (null e falsy), mas o tipo deve ser boolean estrito.
        hasPermission = Boolean(membership && ['owner', 'admin'].includes(membership.role))
      }
    } else {
      // Legacy: get first membership (backward compat)
      const { data: membership } = await supabaseAdmin
        .from('memberships_crmecoup')
        .select('org_id, role')
        .eq('user_id', currentUser.id)
        .limit(1)
        .maybeSingle()

      if (membership) {
        targetOrgId = membership.org_id
        callerRole = membership.role
        hasPermission = ['owner', 'admin'].includes(membership.role)
      }
    }

    if (!targetOrgId) {
      throw new Error('Organization not found')
    }

    if (!hasPermission) {
      throw new Error('Insufficient permissions')
    }

    // SECURITY #24: allow-list de roles + teto de privilégio. Antes, `role` vinha do body
    // e era inserido sem validação -> admin criava usuário 'owner'/'reseller_admin'.
    const VALID_ROLES = ['owner', 'admin', 'agent', 'member', 'viewer', 'reseller_admin']
    const finalRole = role || 'agent'
    if (!VALID_ROLES.includes(finalRole)) {
      throw new Error(`Invalid role: ${finalRole}`)
    }
    // Só super admin concede 'reseller_admin'; 'owner' só por super admin ou owner da org.
    if (finalRole === 'reseller_admin' && !callerIsSuperAdmin) {
      throw new Error("Insufficient permissions to grant role 'reseller_admin'")
    }
    if (finalRole === 'owner' && !callerIsSuperAdmin && callerRole !== 'owner') {
      throw new Error("Insufficient permissions to grant role 'owner' (requires owner or super admin)")
    }

    // Try to create user. If email already exists globally in auth.users (user from
    // another org), fall back to attaching the existing user to this org instead of
    // erroring out — preserves UX expectation of "convidar membro".
    let userId: string
    let userEmail: string
    let reusedExisting = false

    const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })

    if (createError) {
      const msg = (createError as { message?: string }).message || ''
      const code = (createError as { code?: string }).code || ''
      const isDuplicate = /already.*registered|email.*exists|user.*exists/i.test(msg) || code === 'email_exists'
      if (!isDuplicate) throw createError

      // Lookup existing user by email via RPC (escala alem de 200 usuarios)
      const { data: foundId, error: findErr } = await supabaseAdmin.rpc('find_user_by_email', { p_email: email.toLowerCase() })
      if (findErr || !foundId) throw new Error('Email ja cadastrado mas usuario nao encontrado')
      const found = { id: foundId as string }

      // Check if already member of target org
      const { data: existingMembership } = await supabaseAdmin
        .from('memberships_crmecoup')
        .select('id, role')
        .eq('user_id', found.id)
        .eq('org_id', targetOrgId)
        .maybeSingle()

      if (existingMembership) {
        return new Response(
          JSON.stringify({
            success: false,
            error: 'Usuario ja e membro desta organizacao',
            code: 'ALREADY_MEMBER',
          }),
          { headers: { ...corsH, 'Content-Type': 'application/json' }, status: 409 },
        )
      }

      userId = found.id
      userEmail = email
      reusedExisting = true
    } else {
      if (!newUser.user) throw new Error('Failed to create user')
      userId = newUser.user.id
      userEmail = newUser.user.email || email
    }

    // Create membership using admin client (bypasses RLS)
    const { error: membershipCreateError } = await supabaseAdmin
      .from('memberships_crmecoup')
      .insert({
        org_id: targetOrgId,
        user_id: userId,
        role: finalRole, // SECURITY #24: role validado contra allow-list + teto de privilégio
        custom_role_id: custom_role_id || null,
      })

    if (membershipCreateError) {
      // Only delete the user if we just created it (don't nuke existing users)
      if (!reusedExisting) {
        await supabaseAdmin.auth.admin.deleteUser(userId)
      }
      throw membershipCreateError
    }

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: userId,
          email: userEmail,
        },
        reused_existing_user: reusedExisting,
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: 200,
      },
    )
  } catch (error) {
    console.error('Error creating user:', error)
    const message = error instanceof Error ? error.message : String(error)
    const isAuthError = message === 'Unauthorized' || message === 'Insufficient permissions'

    return new Response(
      JSON.stringify({
        success: false,
        error: sanitizeError(error),
      }),
      {
        headers: { ...corsH, 'Content-Type': 'application/json' },
        status: isAuthError ? 401 : 400,
      },
    )
  }
})
