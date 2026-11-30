import { NextResponse } from 'next/server'
import connectToDatabase from '@/lib/mongodb'
import Employee from '@/models/Employee'
import { getAuthUser, hashPassword } from '@/lib/auth'
import { normalizeEmployeeStatus, parseEmployeeStatus } from '@/lib/employeeStatus'

export async function GET(req: Request) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await connectToDatabase()
    const { searchParams } = new URL(req.url)
    const directory = searchParams.get('directory')

    const serialize = (docs: any[]) => docs.map((doc) => {
      const obj = doc.toObject()
      return {
        ...obj,
        id: obj._id.toString(),
        status: normalizeEmployeeStatus(obj.status)
      }
    })

    if (directory === 'assignees') {
      const people = await Employee.find({
        role: { $in: ['Employee', 'Director', 'Project Head'] }
      }).select('_id firstName lastName role status').sort({ firstName: 1 })
      return NextResponse.json(serialize(
        people.filter(person => normalizeEmployeeStatus(person.status) === 'Active')
      ))
    }

    if (user.role === 'Director') {
      const employees = await Employee.find().select('-passwordHash').sort({ firstName: 1 })
      return NextResponse.json(serialize(employees))
    }

    if (user.role === 'Project Head') {
      const allowedIds = user.assignedEmployees || []
      const filter = { $or: [{ _id: { $in: allowedIds } }, { _id: user._id }] }
      const employees = await Employee.find(filter).select('-passwordHash').sort({ firstName: 1 })
      return NextResponse.json(
        serialize(
          employees.filter(emp =>
            emp._id.toString() === user._id.toString() || normalizeEmployeeStatus(emp.status) !== 'Inactive'
          )
        )
      )
    }

    // Employee role: return self only
    const self = await Employee.find({ _id: user._id }).select('-passwordHash')
    return NextResponse.json(serialize(self))
  } catch (error: any) {
    console.error('Employees GET API error:', error)
    return NextResponse.json({ error: 'Failed to fetch employees' }, { status: 500 })
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthUser(req)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    if (user.role !== 'Director') {
      return NextResponse.json({ error: 'Forbidden: Only Director can add employees' }, { status: 403 })
    }

    await connectToDatabase()
    const body = await req.json()
    const { firstName, lastName, email, phone, role, status, password, assignedProjects, assignedEmployees } = body

    if (!firstName || !String(firstName).trim() || !email || !String(email).trim() || !password) {
      return NextResponse.json({ error: 'Name, Email, and Password are required' }, { status: 400 })
    }

    const accountRole = role || 'Employee'
    if (!['Director', 'Project Head', 'Employee'].includes(accountRole)) {
      return NextResponse.json({ error: 'A valid account role is required' }, { status: 400 })
    }
    const initialStatus = status === undefined || status === null || status === ''
      ? 'Active'
      : parseEmployeeStatus(status)
    if (!initialStatus) {
      return NextResponse.json({ error: 'Status must be Active, Absent, or Inactive' }, { status: 400 })
    }

    const cleanEmail = email.toLowerCase().trim()
    const existing = await Employee.findOne({ email: cleanEmail })
    if (existing) {
      return NextResponse.json({ error: 'An employee with this email already exists' }, { status: 400 })
    }

    const passwordHash = await hashPassword(password)

    const newEmp = await Employee.create({
      firstName: firstName.trim(),
      lastName: lastName ? lastName.trim() : '',
      email: cleanEmail,
      phone: phone ? phone.trim() : '',
      role: accountRole,
      status: initialStatus,
      position: body.position ? String(body.position).trim() : '',
      department: body.department ? String(body.department).trim() : '',
      joiningDate: body.joiningDate ? String(body.joiningDate).trim() : '',
      dateOfBirth: body.dateOfBirth ? String(body.dateOfBirth).trim() : '',
      passwordHash,
      assignedProjects: assignedProjects || [],
      assignedEmployees: assignedEmployees || []
    })

    const result = newEmp.toObject()
    delete (result as any).passwordHash

    return NextResponse.json(result, { status: 201 })
  } catch (error: any) {
    console.error('Employees POST API error:', error)
    return NextResponse.json({ error: 'Failed to create employee' }, { status: 500 })
  }
}
