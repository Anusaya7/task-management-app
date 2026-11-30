import { NextRequest, NextResponse } from 'next/server'
import dbConnect from '../../../../lib/mongodb'
import IndependentWork from '../../../../models/IndependentWork'
import { getAuthUser } from '../../../../lib/auth'

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getAuthUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await dbConnect()
    
    const work = await IndependentWork.findById(params.id)
    
    if (!work) {
      return NextResponse.json(
        { message: 'Independent work entry not found' },
        { status: 404 }
      )
    }

    if (user.role === 'Employee' && work.employeeId !== user._id.toString()) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (user.role === 'Project Head') {
      const allowed = [...(user.assignedEmployees || []), user._id.toString()]
      if (!allowed.includes(work.employeeId)) {
        return NextResponse.json({ error: 'Forbidden: Outside assigned scope' }, { status: 403 })
      }
    }
    
    const workObj = work.toObject()
    const normalizedWork = {
      ...workObj,
      id: workObj._id,
      _id: workObj._id,
      comments: (workObj.comments || []).map((comment: any) => ({
        ...comment,
        id: comment.id || comment._id || `${workObj._id}-${comment.timestamp}`
      })),
      attachments: (workObj.attachments || []).map((attachment: any) => ({
        ...attachment,
        id: attachment.id || attachment._id || `${workObj._id}-${attachment.uploadedAt}`
      }))
    }
    
    return NextResponse.json(normalizedWork)
  } catch (error) {
    console.error('Error fetching independent work:', error)
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getAuthUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await dbConnect()

    const existing = await IndependentWork.findById(params.id)
    if (!existing) {
      return NextResponse.json(
        { message: 'Independent work entry not found' },
        { status: 404 }
      )
    }
    if (user.role === 'Employee' && existing.employeeId !== user._id.toString()) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (user.role === 'Project Head') {
      const allowed = [...(user.assignedEmployees || []), user._id.toString()]
      if (!allowed.includes(existing.employeeId)) {
        return NextResponse.json({ error: 'Forbidden: Outside assigned scope' }, { status: 403 })
      }
    }
    
    const body = await request.json()
    const { id, _id, createdAt, employeeId: _ignoredEmpId, ...updateData } = body
    
    // Update updatedAt field
    updateData.updatedAt = new Date()
    
    const work = await IndependentWork.findByIdAndUpdate(
      params.id,
      updateData,
      { new: true, runValidators: true }
    )
    
    if (!work) {
      return NextResponse.json(
        { message: 'Independent work entry not found' },
        { status: 404 }
      )
    }
    
    const workObj = work.toObject()
    const normalizedWork = {
      ...workObj,
      id: workObj._id,
      _id: workObj._id,
      comments: (workObj.comments || []).map((comment: any) => ({
        ...comment,
        id: comment.id || comment._id || `${workObj._id}-${comment.timestamp}`
      })),
      attachments: (workObj.attachments || []).map((attachment: any) => ({
        ...attachment,
        id: attachment.id || attachment._id || `${workObj._id}-${attachment.uploadedAt}`
      }))
    }
    
    return NextResponse.json(normalizedWork)
  } catch (error) {
    console.error('Error updating independent work:', error)
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 400 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getAuthUser(request)
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await dbConnect()

    const existing = await IndependentWork.findById(params.id)
    if (!existing) {
      return NextResponse.json({ message: 'Independent work entry not found' }, { status: 404 })
    }

    if (user.role === 'Employee' && existing.employeeId !== user._id.toString()) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    if (user.role === 'Project Head') {
      const allowed = [...(user.assignedEmployees || []), user._id.toString()]
      if (!allowed.includes(existing.employeeId)) {
        return NextResponse.json({ error: 'Forbidden: Outside assigned scope' }, { status: 403 })
      }
    }

    const work = await IndependentWork.findByIdAndDelete(params.id)
    
    if (!work) {
      return NextResponse.json(
        { message: 'Independent work entry not found' },
        { status: 404 }
      )
    }
    
    return NextResponse.json({ message: 'Independent work entry deleted successfully' })
  } catch (error) {
    console.error('Error deleting independent work:', error)
    return NextResponse.json(
      { message: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    )
  }
}

