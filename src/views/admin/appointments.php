<!-- Appointments Management -->
<div class="container my-5">
    <div class="row">
        <div class="col-12">
            <h2><i class="bi bi-people me-2"></i>Appointment Management</h2>
            <p class="text-muted">Review and manage incoming appointment requests.</p>
        </div>
    </div>

    <!-- Stats Cards -->
    <div class="row mb-4">
        <div class="col-md-3">
            <div class="card text-center">
                <div class="card-body">
                    <h5 class="card-title text-warning">Pending</h5>
                    <h2 class="card-text"><?= count(array_filter($appointments ?? [], fn($a) => $a['status'] === 'pending')) ?></h2>
                </div>
            </div>
        </div>
        <div class="col-md-3">
            <div class="card text-center">
                <div class="card-body">
                    <h5 class="card-title text-success">Approved</h5>
                    <h2 class="card-text"><?= count(array_filter($appointments ?? [], fn($a) => $a['status'] === 'approved')) ?></h2>
                </div>
            </div>
        </div>
        <div class="col-md-3">
            <div class="card text-center">
                <div class="card-body">
                    <h5 class="card-title text-danger">Cancelled</h5>
                    <h2 class="card-text"><?= count(array_filter($appointments ?? [], fn($a) => $a['status'] === 'cancelled')) ?></h2>
                </div>
            </div>
        </div>
        <div class="col-md-3">
            <div class="card text-center">
                <div class="card-body">
                    <h5 class="card-title text-primary">Total</h5>
                    <h2 class="card-text"><?= count($appointments ?? []) ?></h2>
                </div>
            </div>
        </div>
    </div>

    <!-- Appointments List -->
    <div class="row">
        <div class="col-12">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-list-check me-2"></i>All Appointments</h5>
                </div>
                <div class="card-body">
                    <?php if (empty($appointments)): ?>
                        <div class="text-center py-5">
                            <i class="bi bi-calendar-x text-muted" style="font-size: 3rem;"></i>
                            <h5 class="text-muted mt-3">No appointments yet</h5>
                            <p class="text-muted">Appointments will appear here once users start booking.</p>
                        </div>
                    <?php else: ?>
                        <div class="table-responsive">
                            <table class="table table-hover">
                                <thead>
                                    <tr>
                                        <th>Patient</th>
                                        <th>Date & Time</th>
                                        <th>Contact</th>
                                        <th>Status</th>
                                        <th>Booked</th>
                                        <th>Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <?php foreach ($appointments as $appointment): ?>
                                        <tr>
                                            <td>
                                                <strong><?= htmlspecialchars($appointment['full_name']) ?></strong><br>
                                                <small class="text-muted">@<?= htmlspecialchars($appointment['username']) ?></small>
                                            </td>
                                            <td>
                                                <strong><?= date('M j, Y', strtotime($appointment['date'])) ?></strong><br>
                                                <span class="text-muted">
                                                    <?= date('g:i A', strtotime($appointment['start_time'])) ?> - 
                                                    <?= date('g:i A', strtotime($appointment['end_time'])) ?>
                                                </span><br>
                                                <?php if (!empty($appointment['slot_description'])): ?>
                                                    <small class="badge bg-light text-dark"><?= htmlspecialchars($appointment['slot_description']) ?></small>
                                                <?php endif; ?>
                                            </td>
                                            <td>
                                                <i class="bi bi-envelope me-1"></i><?= htmlspecialchars($appointment['email']) ?>
                                            </td>
                                            <td>
                                                <?php 
                                                $statusClasses = [
                                                    'pending' => 'bg-warning text-dark',
                                                    'approved' => 'bg-success',
                                                    'cancelled' => 'bg-danger'
                                                ];
                                                $statusClass = $statusClasses[$appointment['status']] ?? 'bg-secondary';
                                                ?>
                                                <span class="badge <?= $statusClass ?>"><?= ucfirst($appointment['status']) ?></span>
                                            </td>
                                            <td>
                                                <small class="text-muted"><?= date('M j, g:i A', strtotime($appointment['created_at'])) ?></small>
                                            </td>
                                            <td>
                                                <?php if ($appointment['status'] === 'pending'): ?>
                                                    <div class="btn-group" role="group">
                                                        <a href="/admin/appointments/<?= $appointment['id'] ?>/approve" 
                                                           class="btn btn-sm btn-success" 
                                                           onclick="return confirm('Approve this appointment?')">
                                                            <i class="bi bi-check-circle me-1"></i>Approve
                                                        </a>
                                                        <a href="/admin/appointments/<?= $appointment['id'] ?>/cancel" 
                                                           class="btn btn-sm btn-danger"
                                                           onclick="return confirm('Cancel this appointment?')">
                                                            <i class="bi bi-x-circle me-1"></i>Cancel
                                                        </a>
                                                    </div>
                                                <?php else: ?>
                                                    <span class="text-muted">No actions available</span>
                                                <?php endif; ?>
                                            </td>
                                        </tr>
                                    <?php endforeach; ?>
                                </tbody>
                            </table>
                        </div>
                    <?php endif; ?>
                </div>
            </div>
        </div>
    </div>
</div>
