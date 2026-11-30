import { NextResponse } from 'next/server'
import connectToDatabase from '@/lib/mongodb'
import Employee from '@/models/Employee'
import Attendance from '@/models/Attendance'
import Project from '@/models/Project'
import { getAuthUser, hashPassword, getTodayKolkata } from '@/lib/auth'
import { isInactiveEmployee, normalizeEmployeeStatus, parseEmployeeStatus } from '@/lib/employeeStatus'

export async function GET(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await connectToDatabase()
    const emp = await Employee.findById(params.id).select('-passwordHash')
    if (!emp) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    if (user.role === 'Employee' && params.id !== user._id.toString()) {
      return NextResponse.json({ error: 'Forbidden: You can only view your own profile' }, { status: 403 })
    }

    if (user.role === 'Project Head') {
      const allowed = user.assignedEmployees || []
      if (!allowed.includes(params.id) && params.id !== user._id.toString()) {
        return NextResponse.json({ error: 'Forbidden: Employee outside assigned scope' }, { status: 403 })
      }
    }

    const result = emp.toObject()
    result.status = normalizeEmployeeStatus(result.status)
    return NextResponse.json(result)
  } catch (error: any) {
    console.error('Employee GET by ID error:', error)
    return NextResponse.json({ error: 'Failed to fetch employee' }, { status: 500 })
  }
}

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const isSelfEdit = params.id === user._id.toString()
    if (user.role !== 'Director' && !isSelfEdit) {
      return NextResponse.json({ error: 'Forbidden: Only Director can edit other employee details' }, { status: 403 })
    }

    await connectToDatabase()
    const body = await req.json()
    const hasStatus = Object.prototype.hasOwnProperty.call(body, 'status')
    const requestedStatus = hasStatus ? parseEmployeeStatus(body.status) : null
    if (hasStatus && !requestedStatus) {
      return NextResponse.json({ error: 'Status must be Active, Absent, or Inactive' }, { status: 400 })
    }
    const emp = await Employee.findById(params.id)
    if (!emp) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    if (user.role !== 'Director') {
      // Non-directors may only edit their own basic profile fields; reject privilege/scope changes
      if (
        (body.role && body.role !== emp.role) ||
        (hasStatus && requestedStatus !== normalizeEmployeeStatus(emp.status)) ||
        body.assignedProjects !== undefined ||
        body.assignedEmployees !== undefined
      ) {
        return NextResponse.json({ error: 'Forbidden: Only Director can modify role, status, or assignments' }, { status: 403 })
      }
    }

    const removesAvailableDirector = user.role === 'Director' && emp.role === 'Director' &&
      (requestedStatus === 'Inactive' || (body.role && body.role !== 'Director'))
    if (removesAvailableDirector) {
      if (requestedStatus === 'Inactive' && emp._id.toString() === user._id.toString()) {
        return NextResponse.json({ error: 'You cannot deactivate your own Director account.' }, { status: 409 })
      }

      const otherDirectors = await Employee.find({
        role: 'Director',
        _id: { $ne: emp._id }
      }).select('status')
      const remainingDirectors = otherDirectors.filter(director =>
        !isInactiveEmployee(director.status)
      ).length
      if (remainingDirectors === 0) {
        return NextResponse.json({ error: 'At least one available Director account must remain.' }, { status: 409 })
      }
    }

    if (body.firstName !== undefined) {
      const cleanFirst = String(body.firstName).trim()
      if (!cleanFirst) {
        return NextResponse.json({ error: 'First Name cannot be empty' }, { status: 400 })
      }
      emp.firstName = cleanFirst
    }
    if (body.lastName !== undefined) emp.lastName = String(body.lastName).trim()
    if (body.email !== undefined) {
      const cleanEmail = String(body.email).toLowerCase().trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return NextResponse.json({ error: 'Please enter a valid email address' }, { status: 400 })
      }
      if (cleanEmail !== emp.email) {
        const duplicateEmail = await Employee.findOne({ email: cleanEmail, _id: { $ne: emp._id } }).select('_id')
        if (duplicateEmail) {
          return NextResponse.json({ error: 'Another employee with this email already exists' }, { status: 409 })
        }
        emp.email = cleanEmail
      }
    }
    if (body.phone !== undefined) emp.phone = String(body.phone).trim()
    if (body.position !== undefined) emp.position = String(body.position).trim()
    if (body.department !== undefined) emp.department = String(body.department).trim()
    if (body.username !== undefined) emp.username = String(body.username).trim()
    if (body.profilePicture !== undefined) {
      emp.profilePicture = typeof body.profilePicture === 'string' ? body.profilePicture : ''
    }
    if (user.role === 'Director') {
      if (body.joiningDate !== undefined) (emp as any).joiningDate = String(body.joiningDate).trim()
      if (body.dateOfBirth !== undefined) (emp as any).dateOfBirth = String(body.dateOfBirth).trim()
      if (body.role) emp.role = body.role
      if (body.role && body.role !== 'Project Head') {
        emp.assignedProjects = []
        emp.assignedEmployees = []
      }
    }

    if (user.role === 'Director' && body.assignedProjects !== undefined) {
      if (emp.role !== 'Project Head' || !Array.isArray(body.assignedProjects)) {
        return NextResponse.json({ error: 'Project access can only be assigned to a Project Head.' }, { status: 400 })
      }
      const projectIds = body.assignedProjects.filter(
        (id: unknown): id is string => typeof id === 'string' && id.length > 0
      )
      if (projectIds.length !== body.assignedProjects.length) {
        return NextResponse.json({ error: 'Project IDs must be valid strings.' }, { status: 400 })
      }
      const uniqueProjectIds: string[] = Array.from(new Set<string>(projectIds))
      const existingProjects = await Project.countDocuments({ _id: { $in: uniqueProjectIds } })
      if (existingProjects !== uniqueProjectIds.length) {
        return NextResponse.json({ error: 'One or more selected projects no longer exist.' }, { status: 400 })
      }
      emp.assignedProjects = uniqueProjectIds
    }

    if (user.role === 'Director' && body.assignedEmployees !== undefined) {
      if (emp.role !== 'Project Head' || !Array.isArray(body.assignedEmployees)) {
        return NextResponse.json({ error: 'Employee access can only be assigned to a Project Head.' }, { status: 400 })
      }
      const employeeIds = body.assignedEmployees.filter(
        (id: unknown): id is string => typeof id === 'string' && id.length > 0
      )
      if (employeeIds.length !== body.assignedEmployees.length) {
        return NextResponse.json({ error: 'Employee IDs must be valid strings.' }, { status: 400 })
      }
      const uniqueEmployeeIds: string[] = Array.from(new Set<string>(employeeIds))
      const assignedEmployeeRecords = await Employee.find({
        _id: { $in: uniqueEmployeeIds },
        role: 'Employee'
      }).select('_id status')
      const activeEmployeeIds = new Set(
        assignedEmployeeRecords
          .filter(employee => normalizeEmployeeStatus(employee.status) === 'Active')
          .map(employee => employee._id.toString())
      )
      if (activeEmployeeIds.size !== uniqueEmployeeIds.length) {
        return NextResponse.json({ error: 'Project Heads can only be assigned existing active employees.' }, { status: 400 })
      }
      emp.assignedEmployees = uniqueEmployeeIds
    }

    if (user.role === 'Director' && requestedStatus && requestedStatus !== emp.status) {
      emp.status = requestedStatus
      // Record attendance event if status changed to Absent
      if (requestedStatus === 'Absent') {
        const today = getTodayKolkata()
        await Attendance.create({
          employeeId: emp._id.toString(),
          employeeName: `${emp.firstName} ${emp.lastName}`,
          date: today,
          status: 'Absent',
          markedBy: user._id.toString(),
          actionTaken: body.absenceAction || 'Carry Forward'
        })
      }
    }

    if (body.newPassword) {
      emp.passwordHash = await hashPassword(body.newPassword)
    }

    emp.updatedAt = new Date()
    await emp.save()

    const result = emp.toObject()
    delete (result as any).passwordHash
    result.status = normalizeEmployeeStatus(result.status)

    return NextResponse.json(result)
  } catch (error: any) {
    console.error('Employee PUT API error:', error)
    return NextResponse.json({ error: 'Failed to update employee' }, { status: 500 })
  }
}

export async function DELETE(req: Request, { params }: { params: { id: string } }) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (user.role !== 'Director') {
      return NextResponse.json({ error: 'Forbidden: Only Director can delete employee' }, { status: 403 })
    }

    await connectToDatabase()
    // Soft delete by setting status to Inactive so historical records remain intact
    const emp = await Employee.findById(params.id)
    if (!emp) {
      return NextResponse.json({ error: 'Employee not found' }, { status: 404 })
    }

    if (emp.role === 'Director') {
      if (emp._id.toString() === user._id.toString()) {
        return NextResponse.json({ error: 'You cannot deactivate your own Director account.' }, { status: 409 })
      }

      const otherDirectors = await Employee.find({
        role: 'Director',
        _id: { $ne: emp._id }
      }).select('status')
      const remainingDirectors = otherDirectors.filter(director =>
        !isInactiveEmployee(director.status)
      ).length
      if (remainingDirectors === 0) {
        return NextResponse.json({ error: 'At least one available Director account must remain.' }, { status: 409 })
      }
    }

    emp.status = 'Inactive'
    await emp.save()

    return NextResponse.json({ success: true, message: 'Employee set to Inactive' })
  } catch (error: any) {
    console.error('Employee DELETE API error:', error)
    return NextResponse.json({ error: 'Failed to delete employee' }, { status: 500 })
  }
}
