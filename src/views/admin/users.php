<!-- Users Management -->
<div class="container my-5">
    <div class="row">
        <div class="col-12">
            <h2><i class="bi bi-person-lines-fill me-2"></i>User Management</h2>
            <p class="text-muted">Manage registered users and their information.</p>
        </div>
    </div>

    <!-- Users List -->
    <div class="row">
        <div class="col-12">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-people me-2"></i>All Users</h5>
                </div>
                <div class="card-body">
                    <?php if (empty($users)): ?>
                        <div class="text-center py-5">
                            <i class="bi bi-person-x text-muted" style="font-size: 3rem;"></i>
                            <h5 class="text-muted mt-3">No users registered yet</h5>
                            <p class="text-muted">Users will appear here once they register.</p>
                        </div>
                    <?php else: ?>
                        <div class="table-responsive">
                            <table class="table table-hover">
                                <thead>
                                    <tr>
                                        <th>User</th>
                                        <th>Contact Information</th>
                                        <th>Appointments</th>
                                        <th>Joined</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <?php foreach ($users as $user): ?>
                                        <tr>
                                            <td>
                                                <div class="d-flex align-items-center">
                                                    <div class="avatar-placeholder me-3">
                                                        <i class="bi bi-person-circle text-primary" style="font-size: 2rem;"></i>
                                                    </div>
                                                    <div>
                                                        <strong><?= htmlspecialchars($user['full_name']) ?></strong><br>
                                                        <small class="text-muted">@<?= htmlspecialchars($user['username']) ?></small>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <i class="bi bi-envelope me-1"></i><?= htmlspecialchars($user['email']) ?>
                                            </td>
                                            <td>
                                                <span class="badge bg-primary"><?= $user['appointment_count'] ?? 0 ?></span>
                                                <small class="text-muted">appointments</small>
                                            </td>
                                            <td>
                                                <small class="text-muted"><?= date('M j, Y', strtotime($user['created_at'])) ?></small>
                                            </td>
                                            <td>
                                                <span class="badge bg-success">Active</span>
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
